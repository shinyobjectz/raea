// The zoo functions sdk/story calls: story.extract holds the story's own shape, so a change to storySchema() the prompt
// doesn't follow fails here, and its eval scores a perfect answer as perfect; story.draft's and story.revise's script is
// what scriptOf writes, and the revise eval's rows name lenses raea/story has.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { storyDraftFn, storyExtractFn, storyReviseFn } from "../../../zoo/fns.ts";
import { fill } from "../../../zoo/providers/fns.ts";
import { scoreOne } from "../eval/extract.ts";
import { LENSES, scriptOf, storySchema, toData } from "../src/index.ts";
import { launch } from "./fixture.ts";

type J = Record<string, any>;

test("story.extract answers the story without the words a viewer gets: storySchema() with those left out", () => {
  const s: J = storySchema();
  const keep = (o: J, ks: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => ks.includes(k)));
  s.properties = keep(s.properties, ["title", "idea", "values", "facts", "agents", "world", "tellings"]);
  const beat = s.properties.tellings.additionalProperties.items;
  beat.properties = keep(beat.properties, ["shows", "feel", "reveals", "hides", "asks", "setup", "pays"]);
  expect(storyExtractFn.outSchema).toEqual(s);
});

test("the eval scores the gold story as perfect, and nothing as zero", () => {
  const d = toData(launch) as J;
  const gold = JSON.stringify({ ...d, tellings: { main: d.tellings["30s"] } });
  expect(scoreOne(gold, JSON.parse(gold))).toEqual({ valid: 1, holds: 1, beats: 1, eventsF1: 1, arc: 1 });
  expect(scoreOne(gold, null).eventsF1).toBe(0);
});

test("story.draft and story.revise answer the same beat script, and its beats are what scriptOf numbers", () => {
  expect(storyReviseFn.outSchema).toEqual(storyDraftFn.outSchema);
  const beat = (storyDraftFn.outSchema as J).properties.beats.items;
  expect(Object.keys(beat.properties).sort()).toEqual(["onScreen", "says", "seconds"]);
  expect(scriptOf([{ onScreen: "A tent pops up.", says: [{ who: "narrator", says: "One pull." }], seconds: 3 }])).toBe("1. A tent pops up.\n   NARRATOR: One pull.");
});

test("the revise eval's rows name lenses raea/story has, and each fills the control's checklist", () => {
  const root = join(import.meta.dir, "../../..");
  const rows = readFileSync(join(root, "zoo/fns/story.draft/evals.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const checklist = readFileSync(join(root, "zoo/fns/story.revise/checklist.md"), "utf8");
  expect(rows.length).toBeGreaterThan(0);
  for (const r of rows) {
    expect(Object.keys(r.input)).toEqual(["brief"]);
    for (const l of r.lenses) expect(LENSES[l as keyof typeof LENSES]).toBeDefined();
    expect(fill(checklist, { frame: r.editor })).toContain(r.editor);
  }
});
