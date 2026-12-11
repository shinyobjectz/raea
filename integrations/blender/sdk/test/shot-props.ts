// Type-level checks of <BlenderShot>'s props (tsc -p integrations/blender/sdk), never run: a shot names a script, a .blend or both.
import type { BlenderShotProps } from "../src/shot";

export const script: BlenderShotProps = { script: "blender/orbit.ts" };
export const file: BlenderShotProps = { file: "scene.blend" };
export const both: BlenderShotProps = { script: "blender/orbit.ts", file: "scene.blend", engine: "cycles" };
// @ts-expect-error neither a script nor a .blend
export const none: BlenderShotProps = { engine: "eevee" };
