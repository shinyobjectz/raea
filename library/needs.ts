// What a part is made of, read from its imports and followed all the way: its files, the styles in the order they count.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** Every file a file needs, each after what it needs itself. */
export function needs(file: string, had = new Set<string>()): string[] {
  if (had.has(file) || !existsSync(file)) return [];
  had.add(file);
  const its = /\.tsx?$/.test(file)
    ? [...readFileSync(file, "utf8").matchAll(/^(?:im|ex)port [^;]*?"(\.[^"]+)";/gm)]
    : [];
  return [...its.flatMap(([, to]) => needs(join(dirname(file), to), had)), file];
}
