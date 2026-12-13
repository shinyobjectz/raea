// The rendered objects (render/render.sh): one WebP strip per shape and material, TURN steps of light side by side, at
// two sizes. The app's build gives each its own URL; a face loads only its own strip.
import type { ObjectMaterial, ObjectShape } from "./table"

const LARGE = import.meta.glob("./sprites/192/*.webp", { eager: true, query: "?url", import: "default" }) as Record<string, string>
const SMALL = import.meta.glob("./sprites/80/*.webp", { eager: true, query: "?url", import: "default" }) as Record<string, string>

/** The strip for a face this size: the 192 px one from 48 px, else the 80 px one. */
export function stripOf(shape: ObjectShape, material: ObjectMaterial, size: number): string | undefined {
  return size >= 48 ? LARGE[`./sprites/192/${shape}-${material}.webp`] : SMALL[`./sprites/80/${shape}-${material}.webp`]
}
