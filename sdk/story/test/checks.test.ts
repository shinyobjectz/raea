import { expect, test } from "bun:test";
import { analyze, checkStory, compileScript, findingsByBeat, LENSES, scriptOf, type Curve, type Audience, beatsOf } from "../src/index.ts";
import { launch } from "./fixture.ts";

test("the launch story passes every exact check", () => {
  const f = checkStory(launch, "30s");
  expect(f.filter((x) => x.level !== "note")).toEqual([]);
});

test("derived: freedom falls then rises; the opening asks a question the last beat answers", () => {
  const w = analyze(launch, "30s");
  const curves = w.resource<Record<string, Curve>>("Curves")!;
  expect(curves.freedom.levels).toEqual([0, 0, -3, -3, 0]);
  expect(curves.freedom.shape).toBe("fall-rise");
  const aud = beatsOf(w).map((b) => w.must<Audience>(b.e, "Audience"));
  expect(aud[0].open).toEqual(["recipeRuns"]);
  expect(aud[3].answered).toEqual(["recipeRuns"]);
  expect(aud[3].open).toEqual([]);
});

test("a story loads to the same world every time", () => {
  expect(analyze(launch, "30s").toJSON()).toEqual(analyze(launch, "30s").toJSON());
});

test("a telling compiles to a Script, a scene a beat, named by the beat", () => {
  const sc = compileScript(launch, "30s");
  expect(sc.beats).toEqual(["b0", "b1", "b2", "b3"]);
  expect(sc.scenes[1].beats[0].onScreen).toBe("edits the same ad again. the backlog doubles");
  expect(sc.scenes[3].payoff).toBe("pays off how; answers recipeRuns");
  expect(scriptOf([{ onScreen: "A tent glows.", says: [{ who: "narrator", says: "Okay." }] }])).toBe("1. A tent glows.\n   NARRATOR: Okay.");
});

test("checkStory with lenses holds the exact checks and the lenses' findings together, errors first", () => {
  const lenses = launch.lenses!.map((n) => LENSES[n]);
  expect(checkStory(launch, "30s", lenses).filter((f) => f.level === "error")).toEqual([]);
  const flat = { ...launch, tellings: { "30s": [{ shows: ["week"] }] } };
  expect(checkStory(flat, "30s", lenses).some((f) => f.check.startsWith("pas:"))).toBe(true);
});

test("findings are said in the script's numbering, one line a check, errors and the rarest first", () => {
  const f = (check: string, about: string, level: "error" | "warn" | "note" = "warn") => ({ check, level, about, says: `${check} about ${about}` });
  const agent = Object.keys(launch.agents)[0];
  const shown = launch.tellings["30s"][2].shows[0];
  expect(findingsByBeat(launch, [f("and-then", "b1"), f("and-then", "b2"), f("and-then", shown), f("crisis", agent), f("cause", "nowhere", "error"), f("x", "b0", "note")], "30s")).toEqual(
    ["- the whole script: cause about nowhere", `- ${agent}'s arc: crisis about ${agent}`, "- beat 2, beat 3: and-then about beat 2 (said of beat 2; the same holds at each)"]);
});

const tiny = (world: Record<string, any>, beats: any[], extra: Record<string, any> = {}) =>
  ({ kind: "story", values: { v: { neg: "low", pos: "high" } }, agents: { a: {} }, world, tellings: { t: beats }, ...extra }) as any;

test("an event that unsets a fact takes it back from the audience and from a claim (tools/bench/edges.ts)", () => {
  const s = tiny(
    { says: { who: "a", does: "says he was home", sets: ["alibi"], turns: { v: 1 } }, cam: { who: "a", does: "a camera shows him leaving", because: "says", unsets: ["alibi"], turns: { v: -2 } },
      claim: { who: "a", does: "swears to it again", because: "cam", claim: "he was home", proof: ["alibi"], turns: { v: 1 } } },
    [{ shows: ["says"] }, { shows: ["cam"] }, { shows: ["claim"] }],
    { facts: { alibi: "he was home all night" } },
  );
  const w = analyze(s, "t");
  expect(w.must<Audience>(beatsOf(w)[1].e, "Audience").knows).not.toContain("alibi");
  expect(checkStory(s, "t").some((f) => f.check === "claim" && f.about === "claim")).toBe(true);
});

test("two beats sharing an id, and a telling that shows nothing, are findings", () => {
  const e = { x: { who: "a", does: "x", turns: { v: 1 } }, y: { who: "a", does: "y", because: "x", turns: { v: 1 } } };
  expect(checkStory(tiny(e, [{ id: "k", shows: ["x"] }, { id: "k", shows: ["y"] }]), "t").some((f) => f.check === "id" && f.level === "error")).toBe(true);
  expect(checkStory(tiny(e, [{ shows: [] }, { shows: [] }]), "t").some((f) => f.check === "turns" && f.about === "story")).toBe(true);
});
