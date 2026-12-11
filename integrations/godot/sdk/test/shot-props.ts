// Type-level checks of <GodotShot>'s props (tsc -p integrations/godot/sdk), never run: a shot names a script, a scene or both.
import type { GodotShotProps } from "../src/shot";

export const script: GodotShotProps = { script: "godot/spin.ts" };
export const scene: GodotShotProps = { scene: "res://main.tscn", project: "game" };
export const both: GodotShotProps = { script: "godot/spin.ts", scene: "res://main.tscn" };
// @ts-expect-error neither a script nor a scene
export const none: GodotShotProps = { project: "game" };
