// A story and one of its tellings into a world (docs/story.feature ST0b). Components:
//   values  { Key, Value }        facts  { Key, Fact }        agents  { Key, Agent }
//   events  { Key, Event, Order }  (Order: its place in the world's story order)
//   beats   { Key, Beat, Index }   (Index: its place in the telling; Key its id, else "b0", "b1" ...)
// Resources: "Story" (title, premise, idea, lenses, telling's name) and "Keys" (each key's entity, by kind).
import { World, type Entity } from "./ecs.ts";
import type { Agent, AnyStory, Beat, Event, Value } from "./model.ts";

export type REvent = Event<string, string, string, string>;
export type RBeat = Beat<string, string, string, string>;
export type RAgent = Agent<string>;

export type Keys = { values: Record<string, Entity>; facts: Record<string, Entity>; agents: Record<string, Entity>; events: Record<string, Entity>; beats: Entity[] };
export type StoryInfo = { title?: string; premise?: string; idea?: AnyStory["idea"]; lenses: string[]; telling: string };

/** The world of a story told one way. `telling` defaults to the story's first. */
export function load(s: AnyStory, telling?: string): World {
  const name = telling ?? Object.keys(s.tellings)[0];
  const beats = s.tellings[name];
  if (!beats) throw new Error(`the story has no telling named ${name} (it has ${Object.keys(s.tellings).join(", ")})`);
  const w = new World();
  const keys: Keys = { values: {}, facts: {}, agents: {}, events: {}, beats: [] };
  for (const [k, v] of Object.entries(s.values as Record<string, Value>)) keys.values[k] = w.spawn({ Key: k, Value: v });
  for (const [k, f] of Object.entries((s.facts ?? {}) as Record<string, string>)) keys.facts[k] = w.spawn({ Key: k, Fact: { text: f } });
  for (const [k, a] of Object.entries(s.agents as Record<string, RAgent>)) keys.agents[k] = w.spawn({ Key: k, Agent: a });
  Object.entries(s.world as Record<string, REvent>).forEach(([k, e], i) => (keys.events[k] = w.spawn({ Key: k, Event: e, Order: i })));
  (beats as RBeat[]).forEach((b, i) => keys.beats.push(w.spawn({ Key: b.id ?? `b${i}`, Beat: b, Index: i })));
  w.setResource<Keys>("Keys", keys);
  w.setResource<StoryInfo>("Story", { title: s.title, premise: s.premise, idea: s.idea, lenses: s.lenses ?? [], telling: name });
  return w;
}

/** Helpers every system uses. */
export const keysOf = (w: World): Keys => w.resource<Keys>("Keys")!;
export const infoOf = (w: World): StoryInfo => w.resource<StoryInfo>("Story")!;
export const beatsOf = (w: World): { e: Entity; key: string; beat: RBeat; index: number }[] =>
  keysOf(w).beats.map((e) => ({ e, key: w.must<string>(e, "Key"), beat: w.must<RBeat>(e, "Beat"), index: w.must<number>(e, "Index") }));
export const eventsOf = (w: World): { e: Entity; key: string; ev: REvent; order: number }[] =>
  Object.entries(keysOf(w).events).map(([key, e]) => ({ e, key, ev: w.must<REvent>(e, "Event"), order: w.must<number>(e, "Order") }));
