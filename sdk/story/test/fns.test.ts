// The zoo functions sdk/story calls (zoo/fns/story.write, story.extract) hold the story's own shape and example, so a
// change to storySchema() or the launch fixture that the prompts don't follow fails here.
import { expect, test } from "bun:test";
import { storyExtractFn, storyWriteFn } from "../../../zoo/fns.ts";
import { storySchema, toData, type AnyStory } from "../src/index.ts";
import { launch } from "./fixture.ts";

type J = Record<string, any>;

test("story.write answers a whole story: its schema is storySchema()", () => {
  expect(storyWriteFn.outSchema).toEqual(storySchema());
});

test("story.extract answers the story without the words a viewer gets: storySchema() with those left out", () => {
  const s: J = storySchema();
  const keep = (o: J, ks: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => ks.includes(k)));
  s.properties = keep(s.properties, ["title", "idea", "values", "facts", "agents", "world", "tellings"]);
  const beat = s.properties.tellings.additionalProperties.items;
  beat.properties = keep(beat.properties, ["shows", "feel", "reveals", "hides", "asks", "setup", "pays"]);
  expect(storyExtractFn.outSchema).toEqual(s);
});

test("story.write's one valid story is the launch fixture", () => {
  expect(storyWriteFn.system).toContain(JSON.stringify(toData(launch as AnyStory)));
});
