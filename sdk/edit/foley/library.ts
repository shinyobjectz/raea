// Author recordings stay outside the installed palette. Only chosen cuts decode.
import { fileURLToPath } from "node:url";
import { resolve } from "../../path";
import { RATE } from "../cut";
import { librarySounds } from "../library";
import { rank } from "./choice";
import { readPalette } from "./perform";

const builtin = fileURLToPath(new URL("../../audio/foley/palette.json", import.meta.url));

export function collection(
  which = "builtin",
  libraries: string[] = [],
  saved?: Record<string, string>,
) {
  const file = which === "builtin" ? builtin : resolve(which);
  const palette = readPalette(file);
  palette.recordings = new Map();
  const recordings = palette.recordings;
  const slots = new Map(palette.materials.map((m, i) => [m.name.toLowerCase(), i]));
  // Stable cut numbers let a saved plan survive additions to a user's library.
  // A plan can only name recordings in the libraries explicitly passed again.
  const ids = new Map<string, number>();
  for (const [index, key] of Object.entries(saved ?? {})) {
    const n = Number(index);
    if (Number.isSafeInteger(n) && !(n in palette.cuts) && n < 1e7) ids.set(key, n);
  }
  let next = palette.cuts.length;
  for (const n of ids.values()) next = Math.max(next, n + 1);
  for (const sound of librarySounds(libraries)) {
    const { name, attack, credit } = sound;
    const cuts = sound.files.map(({ file, key }) => {
      const id = ids.get(key) ?? next++;
      recordings.set(id, { key, file, attack, credit });
      // A rough duration is enough to arrange a bed. Before playback measure
      // each chosen file's real length, attack, peak and level.
      palette.cuts[id] = [0, RATE, 0, 0, 0, 0];
      return id;
    });
    const id = slots.get(name.toLowerCase()) ?? palette.materials.length;
    slots.set(name.toLowerCase(), id);
    palette.materials[id] = {
      name,
      action: sound.action ?? "hit",
      cuts,
      gainDb: sound.gainDb,
      words: [name, ...[sound.tags ?? ""].flat()].join(" "),
    };
  }
  return { file, palette };
}

/** Every sound there is, or those that go with some words, the nearest first. */
export function catalog(which?: string, libraries?: string[], about?: string) {
  const { palette } = collection(which, libraries);
  const found = about
    ? rank({ note: about }, palette, 0.5)
        .filter((c) => c.matches.length)
        .map((c) => palette.materials[c.index])
    : palette.materials;
  return found.map(({ name, action, cuts, words }) => ({
    name,
    action,
    variants: cuts.length,
    words,
  }));
}
