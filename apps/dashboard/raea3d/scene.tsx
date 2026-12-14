// Ideate's 3D scene drawn by raea (12-02, Shane: "lets do webgpu… raea id prefer that"): the scene the maker wrote
// (src/harness/voice-views.ts Scene: things placed in metres, a sky, fog, ground, the light's time, a camera) built
// with raea's own components (Canvas3D, Mesh3d, StandardMaterial, raea's lights, camera and fog) and played by
// @raea/web on raea's engine (raea-web: raea-runtime-render on wasm32, WebGPU) in the page. The same components render
// natively with `raea render`. Bundled with build.ts into vendor/raea3d/scene.js; the engine's module is loaded
// from where the caller says (it's too large for the dashboard's own files).
//   const s = await playScene(stage, scene, { engine: "https://…/raea_web.js" })   s.set(scene); s.stop()
import { useSyncExternalStore } from "react"
import { AbsoluteFill, Composition, getCompositions, registerRoot, useCurrentFrame } from "raea"
import { Canvas3D, Cone, Cuboid, Cylinder, Sphere, Torus } from "raea/3d"
import { Camera3d } from "raea/camera"
import { AmbientLight, DirectionalLight, PointLight } from "raea/light"
import { Mesh3d } from "raea/mesh"
import { StandardMaterial } from "raea/pbr"
import { Quat, Transform } from "raea/transform"
import { Fog } from "@raea/render/3d/effects"
import { loadRaea, play, type Playing, type RaeaWebModule } from "@raea/web"

export type V3 = [number, number, number]
export interface Thing { id: string; kind: string; label: string; at: V3; size: V3; color: string; turn: number; glow: boolean; text?: string }
export interface Scene {
  title: string
  mood: string
  sky: { top: string; bottom: string }
  fog: number
  ground: { kind: string; color: string }
  light: { time: "dawn" | "day" | "dusk" | "night" | "studio"; color: string }
  camera: { from: V3; to: V3; move: "orbit" | "push" | "drift" | "still"; lens: number }
  objects: Thing[]
}

/* ---------- the scene as it stands, read by the composition each frame ---------- */
let current: Scene | null = null
const subs = new Set<() => void>()
const store = { get: () => current, sub: (f: () => void) => (subs.add(f), () => subs.delete(f)) }
/** how the person has turned the view by dragging: added to the camera's own move */
let turned = { yaw: 0, pitch: 0, zoom: 1 }

const FPS = 30
const rad = (d: number) => (d * Math.PI) / 180
/** the sun by the time of day: its height and how strong it is (lux, as Bevy's DirectionalLight has it) */
const SUN: Record<Scene["light"]["time"], { up: number; lux: number; fill: number }> = {
  dawn: { up: 8, lux: 6000, fill: 500 },
  day: { up: 55, lux: 32000, fill: 2500 },
  dusk: { up: 6, lux: 5000, fill: 450 },
  night: { up: 35, lux: 400, fill: 140 },
  studio: { up: 50, lux: 20000, fill: 3000 },
}

function Thing3d({ t, night }: { t: Thing; night: boolean }) {
  const [w, h, d] = t.size
  const at = (y: number) => Transform.fromXyz(t.at[0], t.at[1] + y, t.at[2]).withRotation(Quat.fromRotationY(rad(t.turn)))
  const mat = (c = t.color, rough = 0.8) => <StandardMaterial base_color={c} perceptual_roughness={rough} {...(t.glow ? { emissive: c } : {})} />
  const glowLight = t.glow ? <PointLight color={t.color} intensity={night ? 400_000 : 120_000} range={Math.max(8, h * 6)} shadow_maps_enabled={false} transform={Transform.fromXyz(t.at[0], t.at[1] + h * 0.8, t.at[2])} /> : null
  switch (t.kind) {
    case "sphere":
      return <><Mesh3d name={t.id} transform={at(h / 2)}><Sphere radius={Math.max(w, h, d) / 2} />{mat()}</Mesh3d>{glowLight}</>
    case "cylinder":
      return <><Mesh3d name={t.id} transform={at(h / 2)}><Cylinder radius={Math.max(w, d) / 2} half_height={(h) / 2} />{mat()}</Mesh3d>{glowLight}</>
    case "cone":
      return <><Mesh3d name={t.id} transform={at(h / 2)}><Cone radius={Math.max(w, d) / 2} height={h} />{mat()}</Mesh3d>{glowLight}</>
    case "torus":
      return <Mesh3d name={t.id} transform={at(h / 2)}><Torus major_radius={Math.max(w, d) / 2} minor_radius={Math.max(0.02, h / 2)} />{mat()}</Mesh3d>
    case "tree":
      // a trunk and a crown, in the size given
      return (<>
        <Mesh3d name={`${t.id}-trunk`} transform={at(h * 0.2)}><Cylinder radius={Math.max(0.08, w * 0.08)} half_height={(h * 0.4) / 2} />{mat("#5b4636", 0.95)}</Mesh3d>
        <Mesh3d name={`${t.id}-crown`} transform={at(h * 0.65)}><Cone radius={Math.max(w, d) / 2} height={h * 0.7} />{mat(t.color, 0.9)}</Mesh3d>
      </>)
    case "rock":
      return <Mesh3d name={t.id} transform={Transform.fromXyz(t.at[0], t.at[1] + h * 0.35, t.at[2]).withRotation(Quat.fromEuler("XYZ", rad(8), rad(t.turn), rad(5))).withScale([w / 2, h / 2, d / 2])}><Sphere radius={1} />{mat(t.color, 0.95)}</Mesh3d>
    case "figure":
      return (<>
        <Mesh3d name={`${t.id}-body`} transform={at(h * 0.42)}><Cylinder radius={Math.max(0.12, w * 0.38)} half_height={(h * 0.62) / 2} />{mat()}</Mesh3d>
        <Mesh3d name={`${t.id}-head`} transform={at(h * 0.86)}><Sphere radius={Math.max(0.09, h * 0.07)} />{mat("#d9b89c", 0.7)}</Mesh3d>
      </>)
    case "lamp":
      return (<>
        <Mesh3d name={`${t.id}-pole`} transform={at(h * 0.45)}><Cylinder radius={Math.max(0.04, w * 0.08)} half_height={(h * 0.9) / 2} />{mat("#2c2c30", 0.6)}</Mesh3d>
        <Mesh3d name={`${t.id}-light`} transform={at(h * 0.95)}><Sphere radius={Math.max(0.12, w * 0.3)} /><StandardMaterial base_color={t.color} emissive={t.color} /></Mesh3d>
        <PointLight color={t.color} intensity={night ? 600_000 : 150_000} range={Math.max(10, h * 5)} shadow_maps_enabled transform={Transform.fromXyz(t.at[0], t.at[1] + h * 0.95, t.at[2])} />
      </>)
    // words in 3D need raea's shape module (Manifold), not loaded here: a sign's board stands in for them
    case "text":
    case "slab":
    case "building":
    case "box":
    default:
      return <><Mesh3d name={t.id} transform={at(h / 2)}><Cuboid half_size={[w / 2, h / 2, d / 2]} />{mat(t.color, t.kind === "building" ? 0.85 : 0.75)}</Mesh3d>{glowLight}</>
  }
}

function IdeateScene() {
  const s = useSyncExternalStore(store.sub, store.get)
  const frame = useCurrentFrame()
  if (!s) return <AbsoluteFill style={{ background: "#1a1a1c" }} />
  const sun = SUN[s.light.time] ?? SUN.day
  const night = s.light.time === "night"
  // the camera: its own move over time, and however they've turned it
  const [fx, fy, fz] = s.camera.from, [tx, ty, tz] = s.camera.to
  const dist = Math.hypot(fx - tx, fz - tz) * turned.zoom
  const t = frame / FPS
  const swing = s.camera.move === "orbit" ? t * 0.06 : s.camera.move === "drift" ? Math.sin(t * 0.25) * 0.12 : 0
  const yaw = Math.atan2(fx - tx, fz - tz) + swing + turned.yaw
  const push = s.camera.move === "push" ? Math.max(0.6, 1 - t * 0.01) : 1
  const height = Math.max(0.3, fy - ty + turned.pitch * dist)
  const eye: V3 = [tx + Math.sin(yaw) * dist * push, ty + height * push, tz + Math.cos(yaw) * dist * push]
  const far = 20 + (1 - s.fog) * 260
  return (
    <AbsoluteFill style={{ background: s.sky.bottom }}>
      <Canvas3D>
        <Camera3d transform={Transform.fromXyz(...eye).lookingAt([tx, ty, tz])} projection={{ Perspective: { fov: rad(Math.max(14, Math.min(100, 2 * Math.atan(18 / s.camera.lens) * (180 / Math.PI)))) } } as never}>
          <Fog color={s.sky.bottom} near={far * 0.15} far={far} />
        </Camera3d>
        <DirectionalLight illuminance={sun.lux} color={s.light.color} shadow_maps_enabled transform={Transform.fromXyz(Math.cos(rad(40)) * 30, Math.sin(rad(sun.up)) * 40, Math.sin(rad(40)) * 30).lookingAt([0, 0, 0])} />
        <AmbientLight color={s.sky.top} brightness={sun.fill} />
        {s.ground.kind !== "none" ? (
          <Mesh3d name="ground" transform={Transform.fromXyz(0, -0.05, 0)}>
            <Cuboid half_size={[300, 0.05, 300]} />
            <StandardMaterial base_color={s.ground.color} perceptual_roughness={s.ground.kind === "water" ? 0.08 : 0.95} metallic={s.ground.kind === "water" ? 0.2 : 0} />
          </Mesh3d>
        ) : null}
        {s.objects.map((o) => <Thing3d key={o.id} t={o} night={night} />)}
      </Canvas3D>
    </AbsoluteFill>
  )
}

registerRoot(() => <Composition id="ideate-scene" component={IdeateScene} durationInFrames={FPS * 60 * 30} fps={FPS} width={1600} height={900} />)

/* ---------- the page's side ---------- */
const loaders = new Map<string, () => Promise<RaeaWebModule>>()
export interface Played { set(scene: Scene): void; stop(): void; stats(): { frames: number; msPerFrame: number } }

/** whether this browser can draw raea's engine at all */
export const canDraw = () => typeof navigator !== "undefined" && "gpu" in navigator

/** Plays a scene in `stage` on raea's engine; `engine` is raea-web's JS module (its .wasm beside it). Rejects when the
 *  browser has no WebGPU or the engine fails to start. */
export async function playScene(stage: HTMLElement, scene: Scene, o: { engine: string; onFirstFrame?: () => void; onError?: (e: unknown) => void }): Promise<Played> {
  if (!canDraw()) throw new Error("This browser can't draw raea's engine (no WebGPU)")
  let load = loaders.get(o.engine)
  if (!load) loaders.set(o.engine, (load = () => import(/* @vite-ignore */ o.engine) as Promise<RaeaWebModule>))
  const m = await loadRaea(load)
  current = scene
  turned = { yaw: 0, pitch: 0, zoom: 1 }
  subs.forEach((f) => f())
  // the composition takes the stage's shape (raea letterboxes a frame of another shape), and is played again when the
  // stage changes shape (a narrower window, the list opened beside it)
  const comp = getCompositions().find((c) => c.id === "ideate-scene")!
  const shape = () => { const r = stage.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? r.height / r.width : 9 / 16 }
  const start = (first: boolean) => {
    const a = shape()
    Object.assign(comp, { width: 1600, height: Math.max(200, Math.round((1600 * a) / 2) * 2) })
    return { a, p: play({ stage, Raea: m.Raea, composition: "ideate-scene", onFirstFrame: first ? o.onFirstFrame : undefined, onError: o.onError }) }
  }
  let now = start(true), again = 0
  const reshaped = new ResizeObserver(() => {
    clearTimeout(again)
    again = window.setTimeout(() => {
      if (Math.abs(shape() - now.a) / now.a < 0.03) return
      now.p.stop()
      now = start(false)
    }, 250)
  })
  reshaped.observe(stage)
  // drag turns the view, the wheel brings it closer
  let drag: { x: number; y: number } | null = null
  const down = (e: PointerEvent) => { drag = { x: e.clientX, y: e.clientY }; stage.setPointerCapture?.(e.pointerId) }
  const move = (e: PointerEvent) => { if (!drag) return; turned.yaw -= (e.clientX - drag.x) * 0.006; turned.pitch = Math.max(-0.4, Math.min(1.2, turned.pitch + (e.clientY - drag.y) * 0.004)); drag = { x: e.clientX, y: e.clientY } }
  const up = () => { drag = null }
  const wheel = (e: WheelEvent) => { e.preventDefault(); turned.zoom = Math.max(0.3, Math.min(3, turned.zoom * Math.exp(e.deltaY * 0.001))) }
  stage.addEventListener("pointerdown", down)
  stage.addEventListener("pointermove", move)
  addEventListener("pointerup", up)
  stage.addEventListener("wheel", wheel, { passive: false })
  return {
    set(next) { current = next; subs.forEach((f) => f()) },
    stop() { clearTimeout(again); reshaped.disconnect(); now.p.stop(); stage.removeEventListener("pointerdown", down); stage.removeEventListener("pointermove", move); removeEventListener("pointerup", up); stage.removeEventListener("wheel", wheel) },
    stats: () => now.p.stats(),
  }
}
