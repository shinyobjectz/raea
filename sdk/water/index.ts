// Water, and anything that runs like it. What's here for a sea, a coast, a river, a pool, a waterfall and rain is three-waterworks';
// what comes loose, is poured, and floats things is our own, drawn as three-waterworks draws drops.
import { onCleanup } from "solid-js";
import { createParticleRenderer } from "three-waterworks";
import * as THREE from "three/webgpu";
import { onChip, onDraw } from "raea";
import { type Loose, loose, type Pour } from "./loose";

export * from "three-waterworks";
export { float } from "./float";
export type { Place, Pour, Solid } from "./loose";

export type Water = Loose & {
  /** what's poured in at a frame, if anything: a round stream, by its middle, how it goes in metres a second, and its radius */
  pour?: (frame: number) => Pour | undefined;
  /** what colour it is, and how many metres of it it takes to show: a metre or two for water, 0.02 for juice, 0.002 for paint */
  color?: THREE.ColorRepresentation;
  deep?: number;
  /** whether its sides are drawn, as glass */
  glass?: boolean;
};

/** Loose water in a scene. It moves once a frame and draws the 3D with itself in it. A Rapier world given to it is stepped by
 *  the scene, in an `onChip` after this. */
export function water(o: Water) {
  const it = loose(o),
    lit = o.color !== undefined && liquid(o.color, o.deep ?? 0.05),
    seen = createParticleRenderer(it.place, {
      spacing: it.spacing,
      ellipsoids: it.shape,
      // its foam is a sea's, which juice and paint have none of
      ...(!lit && { aeration: it.foam }),
      tracedRefraction: true,
      ...(lit && { lighting: lit }),
      ...(o.glass && { glass: { min: o.from, max: o.to } }),
    });
  onChip(({ renderer, dt, frame }) => it.step(renderer, dt, o.pour?.(frame), frame));
  onDraw(({ renderer, scene, camera }) => {
    const sun = scene.getObjectsByProperty("isDirectionalLight", true)[0] as THREE.DirectionalLight;
    if (sun) seen.setSun(sun.position.clone().sub(sun.target.position));
    seen.render(renderer, scene, camera);
  });
  onCleanup(() => {
    seen.dispose();
    it.dispose();
  });
  return it;
}
/** What a colour lets through, and gives back, by the metre. */
function liquid(color: THREE.ColorRepresentation, deep: number) {
  const c = new THREE.Color(color),
    a = c.toArray().map((v) => -Math.log(Math.min(0.97, Math.max(0.02, v))) / deep);
  return { absorption: new THREE.Color(...a), scattering: c };
}
