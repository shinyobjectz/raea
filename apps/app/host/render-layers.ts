// Selectable layers (raea docs/review.feature R2c): whether the renders this computer makes carry their layers, so the
// player's Select can pick any 3D part, element or text in them. A setting of this computer, not of a browser: every render
// the host makes (an agent's version, a hand edit, the editor's Render) reads it. On unless turned off. It takes a raea
// that knows `--layers` (its usage line lists it); an older one renders as before.
import { execFile } from "node:child_process"
import { readPrefs, writePref } from "./app-prefs.ts"

/** Selectable layers is on: by default, until the person turns it off. */
export const layersOn = () => readPrefs().layers !== false

export const setLayers = (on: boolean) => writePref("layers", on)

// per raea binary: what its render usage says, asked once (`raea render --help` is refused with the usage line)
const known = new Map<string, Promise<boolean>>()
export function knowsLayers(raea: string): Promise<boolean> {
  let k = known.get(raea)
  if (!k) {
    k = new Promise<boolean>((ok) => execFile(raea, ["render", "--help"], { timeout: 20_000 }, (_e, out, err) => ok(/\[--layers\]/.test(`${out}${err}`))))
    known.set(raea, k)
  }
  return k
}

/** What Settings shows: the switch, and whether this computer's raea can do it. */
export async function layersSetting(raea: string, on?: boolean) {
  if (typeof on === "boolean") setLayers(on)
  return { on: layersOn(), known: await knowsLayers(raea) }
}
