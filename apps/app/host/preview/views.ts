// The throwaway compositions a preview plays (raea docs/preview.feature PV4): a component alone, taking its props from
// the composition's (so the stage's stage.props changes them as it plays), and a model alone under plain light, framed
// by its box. Each is a dotfile beside what it shows (the Compositions page never lists a dotfile), written once per
// source (a still's maker and the stage each have their own, by a tag in its name, so one never removes the file the
// other is about to open), rewritten only when what it would say changes, and removed once the stage has opened it (the stage
// bundles a composition when it opens it; dropView), so a project's folder never keeps one: raea's scan of the
// project would list it as a composition, and git as an untracked file.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { Literal, PropDef } from "../props.ts"
import { readModel } from "./glb.ts"
import { firstMoment, standIns, timeProp } from "./standin.ts"

/** The views written and not yet removed: removed when the host stops. A still's view is written when the still is
 *  asked for and removed once it's drawn, behind the other stills; a list of 25 components asked for and the app
 *  quit left 25 in the project. */
const written = new Set<string>()
/** the host is stopping: a request still under way writes no new view into the project */
let closing = false
const dropWritten = () => {
  for (const f of written) rmSync(f, { force: true })
  written.clear()
}
process.on("exit", dropWritten)
for (const [sig, code] of [["SIGTERM", 143], ["SIGINT", 130], ["SIGHUP", 129]] as const)
  process.on(sig, () => {
    closing = true
    dropWritten()
    // stopping is still the signal's (or the host's own handler's) to do
    if (process.listenerCount(sig) === 1) process.exit(code)
  })

const write = (file: string, text: string) => {
  if (closing) throw new Error("raea is closing")
  if (!existsSync(file) || readFileSync(file, "utf8") !== text) writeFileSync(file, text)
  written.add(file)
  return file
}

/** A view's file removed, once what opened it has it: only ever a file this module wrote. */
export function dropView(file: string): boolean {
  if (!/^\.raea-view-[^/]+\.tsx$/.test(path.basename(file))) return false
  rmSync(file, { force: true })
  written.delete(file)
  return true
}

export interface View {
  /** the wrapper's absolute path: what the stage shows and a still renders */
  file: string
  size: [number, number]
  fps: number
  frames: number
  /** it plays through time though its file doesn't say so: a part given its moment by the preview (timeProp) */
  timed?: boolean
}

/** The component at `file` (relative to `dir`) alone on a frame, with `props` as the composition's defaults. `defs`,
 *  its props as read: a required one nothing gives a value is stood in for (standin.ts), under the props given. */
export function componentView(dir: string, file: string, exp: string, props: Record<string, Literal>, o: { width?: number; height?: number; frames?: number; tag?: string; defs?: PropDef[] } = {}): View {
  const abs = path.join(dir, file)
  const name = path.basename(file, ".tsx")
  const [w, h, frames] = [o.width ?? 1920, o.height ?? 1080, Math.max(1, o.frames ?? 150)]
  const imp = exp === "default" ? `import Part from "./${name}"` : `import { ${exp} as Part } from "./${name}"`
  const t = timeProp(o.defs, props)
  const text = `// raea's preview of ${name}.tsx: made by the app, safe to delete
${imp}
import { AbsoluteFill, Composition, registerRoot${t ? ", useCurrentFrame" : ""} } from "raea"${t ? `\nimport * as React from "react"` : ""}

// a required prop nothing gives a value: a stand-in of its type, so the part draws instead of throwing
const standIn = ${standIns(o.defs, props)}
${
  t
    ? `
// its moment (${t}, seconds) given by nothing: from the first moment it draws, playing on, found in the view's first
// render (where the part can read its clock)
${firstMoment(t)}
let from: number | undefined

const View = (props: Record<string, unknown>) => {
  if (from === undefined) from = firstFrom((React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE?: { H: unknown } }).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE)
  const now = from + useCurrentFrame() / 30
  return (
    <AbsoluteFill>
      <Part {...(standIn as never)} {...({ ${JSON.stringify(t)}: now } as never)} {...(props as never)} />
    </AbsoluteFill>
  )
}
`
    : `
const View = (props: Record<string, unknown>) => (
  <AbsoluteFill>
    <Part {...(standIn as never)} {...(props as never)} />
  </AbsoluteFill>
)
`
}
registerRoot(() => <Composition id=${JSON.stringify(`preview-${name}`)} component={View} defaultProps={${JSON.stringify(props)}} width={${w}} height={${h}} fps={30} durationInFrames={${frames}} />)
`
  return { file: write(path.join(path.dirname(abs), `.raea-view-${name}-${w}x${h}${o.tag ? `.${o.tag}` : ""}.tsx`), text), size: [w, h], fps: 30, frames, ...(t ? { timed: true } : {}) }
}

// a tenth of a millimetre: a prop a few centimetres across keeps its place
const r3 = (n: number) => Math.round(n * 1e4) / 1e4

/** The model at `file` (relative to `dir`) alone under plain light, the camera framing its box from the front
 *  three-quarter; its first clip plays when it has one (the `clip` prop picks another, "" none). */
export function modelView(dir: string, file: string, o: { width?: number; height?: number; /** its lower level of detail (a file in the proxy store): what the view opens on, until its `detail` prop is "full" */ light?: string; /** the .glb raea draws in its place (a converted FBX, OBJ, USD or .blend, in the proxy store) */ from?: string; tag?: string } = {}): View & { target: [number, number, number]; radius: number } {
  const abs = path.join(dir, file)
  const name = path.basename(file).replace(/\.[^.]+$/, "")
  const [w, h] = [o.width ?? 1280, o.height ?? 720]
  const full = o.from ?? `./${path.basename(file)}`
  const m = o.from ? readModel(o.from) : /\.(glb|gltf|vrm)$/i.test(file) ? readModel(abs) : null
  const b = m?.bounds ?? { min: [-1, 0, -1], max: [1, 2, 1] }
  const target = [0, 1, 2].map((k) => r3((b.min[k] + b.max[k]) / 2)) as [number, number, number]
  const radius = Math.max(1e-3, Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) / 2)
  const fov = 0.6
  const d = (radius / Math.sin(fov / 2)) * 1.08
  const dir3 = [0.5, 0.36, 0.79]
  const cam = target.map((t, k) => r3(t + dir3[k] * d))
  const clip = m?.clips[0]
  const fps = 30
  const frames = Math.max(1, Math.round((clip?.seconds ?? 0) * fps)) || 1
  // the model's own folder is the wrapper's, so its src is its file name
  const text = `// raea's preview of ${path.basename(file)}: made by the app, safe to delete
import { AbsoluteFill, Composition, registerRoot } from "raea"
import { Model } from "raea/3d"
import { AmbientLight, DirectionalLight } from "raea/light"
import { Transform } from "raea/transform"
import { Camera3d } from "raea/camera"

const View = ({ clip, detail }: { clip: string; detail: string }) => (
  <AbsoluteFill style={{ background: "#1c1e24" }}>
    <>
      <Camera3d transform={Transform.fromXyz(${cam.join(", ")}).lookingAt([${target.join(", ")}])} projection={{ Perspective: { fov: ${fov}, near: ${Number(Math.min(0.1, d / 50).toPrecision(3))}, far: ${Number(Math.max(1000, d * 50).toPrecision(3))} } }} />
      <AmbientLight brightness={320} />
      <DirectionalLight transform={Transform.fromXyz(${r3(target[0] + radius * 2)}, ${r3(target[1] + radius * 3)}, ${r3(target[2] + radius * 2.5)}).lookingAt([${target.join(", ")}])} illuminance={9000} />
      <Model name=${JSON.stringify(name)} src={${o.light ? `detail === "full" ? ${JSON.stringify(full)} : ${JSON.stringify(o.light)}` : JSON.stringify(full)}} {...(clip ? { animation: clip } : {})} />
    </>
  </AbsoluteFill>
)

registerRoot(() => <Composition id=${JSON.stringify(`view-${name}`)} component={View} defaultProps={{ clip: ${JSON.stringify(clip?.name ?? "")}, detail: ${JSON.stringify(o.light ? "light" : "full")} }} width={${w}} height={${h}} fps={${fps}} durationInFrames={${frames}} />)
`
  return { file: write(path.join(path.dirname(abs), `.raea-view-${name}${o.tag ? `.${o.tag}` : ""}.tsx`), text), size: [w, h], fps, frames, target, radius }
}

/** A Gaussian splat alone, the camera a few metres off its origin (a splat's own size isn't in its header: Orbit and
 *  the wheel find it). */
export function splatView(dir: string, file: string, o: { width?: number; height?: number; tag?: string } = {}): View & { target: [number, number, number]; radius: number; flip: boolean } {
  const abs = path.join(dir, file)
  const name = path.basename(file).replace(/\.[^.]+$/, "")
  const [w, h] = [o.width ?? 1280, o.height ?? 720]
  // a splat trained by raea has its placement beside it (NAME.ply.json) and stands upright; one from elsewhere is
  // usually upside down (its trainer's y points down), so it opens turned over, with Flip to turn it back
  const flip = !existsSync(`${abs}.json`)
  const text = `// raea's preview of ${path.basename(file)}: made by the app, safe to delete
import { AbsoluteFill, Composition, registerRoot } from "raea"
import { Splat } from "raea/3d"
import { Transform } from "raea/transform"
import { Camera3d } from "raea/camera"

const View = ({ flip }: { flip: boolean }) => (
  <AbsoluteFill style={{ background: "#1c1e24" }}>
    <>
      <Camera3d transform={Transform.fromXyz(2.4, 1.6, 3.6).lookingAt([0, 0, 0])} projection={{ Perspective: { fov: 0.6 } }} />
      <Splat src=${JSON.stringify(`./${path.basename(file)}`)} rotation={[flip ? Math.PI : 0, 0, 0]} />
    </>
  </AbsoluteFill>
)

registerRoot(() => <Composition id=${JSON.stringify(`view-${name}`)} component={View} defaultProps={{ flip: ${flip} }} width={${w}} height={${h}} fps={30} durationInFrames={1} />)
`
  return { file: write(path.join(path.dirname(abs), `.raea-view-${name}${o.tag ? `.${o.tag}` : ""}.tsx`), text), size: [w, h], fps: 30, frames: 1, target: [0, 0, 0], radius: 2, flip }
}

/** A font's specimen: a line of big letters, a sentence, and the alphabet with figures, set in the file's own face. */
export function fontView(dir: string, file: string, o: { width?: number; height?: number; tag?: string } = {}): View {
  const abs = path.join(dir, file)
  const name = path.basename(file).replace(/\.[^.]+$/, "")
  const [w, h] = [o.width ?? 1280, o.height ?? 720]
  const text = `// raea's preview of ${path.basename(file)}: made by the app, safe to delete
import { AbsoluteFill, Composition, registerRoot } from "raea"

const View = () => (
  <AbsoluteFill style={{ background: "#f4f1ea", color: "#16181d", padding: 72, fontFamily: "Preview" }}>
    <style>{\`@font-face { font-family: "Preview"; src: url(${JSON.stringify(`./${path.basename(file)}`)}); }\`}</style>
    <div style={{ fontSize: 132, lineHeight: 1.05 }}>Aa Bb Cc 123</div>
    <div style={{ fontSize: 44, marginTop: 36 }}>The quick brown fox jumps over the lazy dog</div>
    <div style={{ fontSize: 28, marginTop: 28, letterSpacing: 1 }}>ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789 !?&@#%</div>
  </AbsoluteFill>
)

registerRoot(() => <Composition id=${JSON.stringify(`view-${name}`)} component={View} width={${w}} height={${h}} fps={30} durationInFrames={1} />)
`
  return { file: write(path.join(path.dirname(abs), `.raea-view-${name}${o.tag ? `.${o.tag}` : ""}.tsx`), text), size: [w, h], fps: 30, frames: 1 }
}
