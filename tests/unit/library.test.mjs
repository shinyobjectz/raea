// What the library hands out: each part comes with all it imports, and its page says what it takes.
import { expect, test } from "bun:test";
import { ALL, files, item, kinds, NAMES, takes, told } from "../../library/build.ts";

test("a part comes with every file it needs, and nothing outside its folder", () => {
  for (const name of [...NAMES, ALL])
    for (const kind of kinds(name)) {
      const all = files(name, kind),
        there = all.map((f) => f.at);
      expect(new Set(there).size).toBe(there.length);
      for (const f of all)
        for (const [, from] of f.is.matchAll(/^(?:import|export) [^;]*?"(\.[^"]+)";/gm)) {
          expect(from).toMatch(/^\.\/[^/]+$/);
          const at = from.slice(2);
          expect([at, `${at}.ts`, `${at}.tsx`].some((x) => there.includes(x))).toBe(true);
        }
    }
});
test("no variable that's handed out can be somebody else's", () => {
  for (const kind of kinds(ALL)) {
    const all = [...files(ALL, kind).map((f) => f.is), ...NAMES.map((n) => told(n, kind))].join(
      "\n",
    );
    // `n--` and the flags of a command aren't
    const bare = all.match(/(?<=[\s("`{[])--(?!raea-)[a-z][\w-]*(?=[\s:,)"`\]])/g) ?? [];
    expect([...new Set(bare)]).toEqual([]);
  }
});
test("a part's page says what it takes, in the words of its framework", () => {
  for (const name of NAMES) {
    expect(kinds(name)).toContain("solid");
    for (const kind of kinds(name)) {
      expect(takes(name, kind).some((t) => t.is === "part")).toBe(true);
      const page = told(name, kind);
      for (const part of ["## Get it", "## Use it", "## Props", "## Get it right", "## Check it"])
        expect(page).toContain(`${part}\n`);
      expect(page).toContain(`/r/${item(name, kind)}.json`);
    }
  }
  expect(told("search", "solid")).toContain("value={text()}");
  expect(told("search", "react")).toContain("value={text}");
  const kindOf = takes("button", "react")[0].props.find((p) => p.name === "kind");
  expect(kindOf).toMatchObject({ or: '"solid"', options: ["main", "solid", "ghost", "quiet"] });
});
