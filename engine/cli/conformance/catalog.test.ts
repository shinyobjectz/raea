// The component library (sdk/raea/library/components, catalog.ts): every listed file is there, every relative import
// in it lands on a file of the library, nothing imports another video framework, and the search finds by use.
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { listed, type Item } from "../src/catalog";

const lib = join(import.meta.dir, "../../../sdk/raea/library/components");
const cat = JSON.parse(readFileSync(join(lib, "catalog.json"), "utf8")) as { sources: Record<string, { licence: string }>; items: Item[] };

describe("the component library", () => {
  test("each item's files and the shared files it needs are there, and each item names a known source", () => {
    const missing = cat.items.flatMap((i) => [...i.files, ...i.needs].filter((f) => !existsSync(join(lib, f))).map((f) => `${i.name}: ${f}`));
    expect(missing).toEqual([]);
    expect(cat.items.filter((i) => !cat.sources[i.from]?.licence).map((i) => i.name)).toEqual([]);
  });

  test("an item's relative imports land inside what it copies, and none is another framework's", () => {
    const bad: string[] = [];
    for (const i of cat.items) {
      const copied = new Set([...i.files, ...i.needs]);
      for (const f of i.files.concat(i.needs).filter((f) => /\.tsx?$/.test(f))) {
        const src = readFileSync(join(lib, f), "utf8");
        if (/from\s+["']@?remotion/.test(src)) bad.push(`${f}: imports remotion`);
        // a package it imports is one `add` installs (its packages), or raea's own, or React
        for (const [, pkg] of src.matchAll(/from\s+"([^".][^"]*)"/g)) if (!/^(raea|raea\/[\w/]+|react|react-dom)$/.test(pkg) && !(i.packages ?? []).includes(pkg)) bad.push(`${f}: imports ${pkg}, not in its packages`);
        for (const [, spec] of src.matchAll(/(?:from\s+|import\s*\(?)"(\.[^"<]*)"/g)) {
          const base = normalize(join(dirname(f), spec));
          if (![base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].some((c) => copied.has(c))) bad.push(`${i.name}: ${f} -> ${spec}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  test("names are unique, so `add NAME` means one thing", () => {
    const names = cat.items.map((i) => i.name);
    expect(names.filter((n, k) => names.indexOf(n) !== k)).toEqual([]);
  });

  test("search: a category, a category/type, and words in what it does", () => {
    expect(listed(cat.items, [])).toContain("text");
    expect(listed(cat.items, ["text/reveal"])).toContain("text/soft-blur-in");
    expect(listed(cat.items, ["text/reveal"])).not.toContain("numbers/");
    expect(listed(cat.items, ["count", "up"]).split("\n")[0]).toContain("count");
    expect(listed(cat.items, ["zzqx"])).toContain("no component in the library");
  });
});
