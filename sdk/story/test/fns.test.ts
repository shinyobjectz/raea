// The zoo function sdk/story calls (zoo/fns/story.extract) holds the story's own shape, so a change to storySchema()
// the prompt doesn't follow fails here; and its eval scores a perfect answer as perfect.
import { expect, test } from "bun:test";
import { storyExtractFn } from "../../../zoo/fns.ts";
import { scoreOne } from "../eval/extract.ts";
import { storySchema, toData } from "../src/index.ts";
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
