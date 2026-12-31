// What a player does: keys, a pointer and presses on things. Each belongs to a frame, so a game played back from its
// recording goes the same way.
import { createSignal, flush, onCleanup } from "solid-js";
import * as THREE from "three/webgpu";
import { type El, world } from "./scene";

export type Event =
  | [frame: number, what: "down" | "up", key: string]
  | [frame: number, what: "move" | "press" | "release", x: number, y: number];
const nowhere = { x: 0, y: 0, down: false },
  [keys, setKeys] = createSignal<ReadonlySet<string>>(new Set<string>()),
  [pointer, setPointer] = createSignal(nowhere);
const every = new Set<(frame: number) => void>(),
  typed = new Set<(key: string) => void>();
/** What a frame's own work on the graphics chip is given. */
export type Chip = {
  renderer: THREE.WebGPURenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  frame: number;
  /** seconds since the frame before */
  dt: number;
};
export const chips = {
  work: new Set<(on: Chip) => unknown>(),
  draw: new Set<(on: Chip) => void>(),
};
const during = <T>(set: Set<T>, fn: T) => {
  set.add(fn);
  onCleanup(() => set.delete(fn));
};

/** Whether a key is held: "left", "space", "a". */
export const useKey = (key: string) => () => keys().has(key);
/** Where the pointer is, in the film's own pixels, and whether it's down. */
export const usePointer = () => pointer;
/** Runs when a key goes down. */
export const onKey = (fn: (key: string) => void) => during(typed, fn);
/** Runs once a frame, before it's drawn: where a game moves. */
export const onFrame = (fn: (frame: number) => void) => during(every, fn);
/** Runs once a frame on the graphics chip, after `onFrame` and before the frame is drawn: a fluid, a crowd, whatever is worked
 *  out there. It's run for every frame in order, drawn or not, and waited for, so what's read back from the chip is there
 *  for the frame it's of. */
export const onChip = (fn: (on: Chip) => unknown) => during(chips.work, fn);
/** Draws the 3D itself, in place of `renderer.render(scene, camera)`. Pages in front of the 3D are drawn over it. */
export const onDraw = (fn: (on: Chip) => void) => during(chips.draw, fn);

export function forget() {
  chips.work.clear();
  chips.draw.clear();
  setKeys(new Set<string>());
  setPointer(nowhere);
  every.clear();
  typed.clear();
  flush();
}
export function take(frame: number, events: Event[], scene: THREE.Scene) {
  for (const e of events) {
    if (e[1] === "down" || e[1] === "up") {
      const [, what, key] = e as [number, string, string];
      setKeys((k) => {
        const n = new Set(k);
        what === "down" ? n.add(key) : n.delete(key);
        return n;
      });
      if (what === "down") for (const fn of typed) fn(key);
    } else {
      const [, what, x, y] = e as [number, string, number, number];
      setPointer((p) => ({ x, y, down: what === "move" ? p.down : what === "press" }));
      if (what === "press") press(x, y, scene);
    }
    flush();
  }
  for (const fn of every) fn(frame);
}

/** Tells the nearest thing under a point that takes presses: a mesh, or an element of a page. */
function press(x: number, y: number, scene: THREE.Scene) {
  if (!world.camera) return;
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2((x / world.W) * 2 - 1, 1 - (y / world.H) * 2), world.camera);
  const hits = ray
    .intersectObjects(scene.children, true)
    .filter((h) => h.object.visible)
    .sort((a, b) =>
      Math.abs(a.distance - b.distance) > 1e-4
        ? a.distance - b.distance
        : b.object.renderOrder - a.object.renderOrder,
    );
  for (const h of hits) {
    const s = h.object.userData.surface;
    if (!s) {
      for (let o: any = h.object; o; o = o.parent)
        if (o.userData.onClick) return o.userData.onClick({ x, y, point: h.point });
      continue;
    }
    const px = s.at[0] + h.uv!.x * s.at[2],
      py = s.at[1] + (1 - h.uv!.y) * s.at[3];
    const under = (el: El): El | undefined => {
      for (const c of [...el.children].reverse()) {
        const found = under(c);
        if (found) return found;
      }
      const [bx, by, w, high] = el.box ?? [];
      return el.props.onClick && px >= bx! && py >= by! && px <= bx! + w! && py <= by! + high!
        ? el
        : undefined;
    };
    const el = under(s.el);
    if (el) return el.props.onClick({ x, y });
  }
}
