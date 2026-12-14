// tools/evals' own arithmetic: the judges' reading of a cut and their agreement with a person, a candidate prompt's
// version, and the loop's numbers from a run record. No model is asked here.
import { expect, test } from "bun:test";
import { storyExtractFn } from "../../zoo/fns.ts";
import { agree, agreePicks, deadAir, ITEMS, RUBRIC, transcriptText } from "./judge.ts";
import { loop, type Entry } from "./loop.ts";
import { withSystem } from "./score.ts";

const w = (text: string, start: number, end: number) => ({ text, start, end });

test("the rubric is cut.judge's answer fields, each with what a yes means, and dead_air, which no judge is asked", () => {
  expect(ITEMS).toEqual(["hook", "rebuilt", "cut_points", "overlays", "captions", "sound", "ship", "dead_air"]);
  for (const k of ITEMS.slice(0, -1)) expect(RUBRIC).toContain(`- ${k}: `);
  expect(RUBRIC).not.toContain("dead_air");
});

test("dead air is raea check's: no with an air-gap error, yes with only warnings or none, n/a when nobody speaks", () => {
  const words = [w("so", 0, 0.2), w("then", 0.3, 0.5), w("nothing", 1.2, 1.6)];
  const gap = (level: "error" | "warn", at: number) => ({ level, at, says: `0.70 s of dead air between "then" and "nothing" at ${at} s in the hook: cut it` });
  expect(deadAir({ words, airgaps: [gap("warn", 0.5), gap("error", 4)] })).toEqual({ answer: "no", reason: 'raea check: 0.70 s of dead air between "then" and "nothing" at 4 s in the hook' });
  expect(deadAir({ words, airgaps: [gap("warn", 0.5)] }).answer).toBe("yes");
  expect(deadAir({ words: words.slice(0, 2), airgaps: [] }).answer).toBe("n/a");
  expect(() => deadAir({ words })).toThrow(/prep it again/);
  expect(transcriptText(words)).toBe("0:00.0-0:00.5 so then\n0:01.2-0:01.6 nothing");
  expect(transcriptText([])).toBe("(nobody speaks)");
});

test("agreement with a person's notes counts the items each judge answers as expected and the flags it shares", () => {
  const expected = { "st--cut": { dead_air: "no", ship: "no" } };
  const rows = [
    { pack: "packs/st--cut", by: "codex", out: { dead_air: { answer: "no" }, ship: { answer: "no" } } },
    { pack: "packs/st--cut/", by: "claude", out: { dead_air: { answer: "yes" }, ship: { answer: "no" } } },
  ];
  const a = agree(expected, rows);
  expect([a.codex.agreed, a.codex.of, a.codex.flaggedNo, a.codex.ofNo]).toEqual([2, 2, 2, 2]);
  expect([a.claude.agreed, a.claude.flaggedNo, a.claude.misses]).toEqual([1, 1, ["st--cut dead_air: yes, expected no"]]);
});

test("a pick read either way round: the judge's side, its flips, and a person's 'same' left out of the count", () => {
  const picks = [{ a: "x", b: "y", pick: "a" }, { a: "p", b: "q", pick: "same" }];
  const rows = [
    { a: "packs/y", b: "packs/x", by: "codex", better: "b", flip: false },
    { a: "packs/p", b: "packs/q", by: "codex", better: "a", flip: true },
  ];
  expect(agreePicks(picks, rows).codex).toEqual({ agreed: 1, of: 1, flips: 1, asked: 2 });
});

test("a candidate prompt is versioned by its text's hash; the function's own text keeps its version", () => {
  expect(withSystem(storyExtractFn).version).toBe(storyExtractFn.version);
  const c = withSystem(storyExtractFn, "be terse");
  expect(c.version).toMatch(new RegExp(`^${storyExtractFn.version.replace(".", "\\.")}\\+[0-9a-f]{8}$`));
  expect(withSystem(storyExtractFn, "be terse").version).toBe(c.version);
  expect(c.user).toBe(storyExtractFn.user);
});

test("the loop's numbers: first-render pass, loops to green, carried and fixed findings, and what each blames", () => {
  const f = (id: string, severity: "error" | "warn", source = "sound") => ({ id, source, severity });
  const e = (id: string, at: number, by: string, of: string, findings: ReturnType<typeof f>[], step?: string): Entry => ({ id, at, by, of, findings, step });
  const l = loop([
    e("1", 1, "raea render", "edit.tsx", [f("s#1", "error")]),
    e("2", 2, "raea render", "edit.tsx", [f("s#1", "error"), f("c#2", "warn", "captions")], "cut"),
    e("3", 3, "raea render", "edit.tsx", [f("c#2", "warn", "captions")]),
    e("4", 4, "raea check", "out/a.mp4", []),
  ]);
  expect(l.firstRender).toEqual({ passed: 0, of: 1 });
  expect(l.loopsToGreen).toEqual([{ of: "edit.tsx", loops: 2 }, { of: "out/a.mp4", loops: 0 }]);
  expect(l.carried).toEqual([{ of: "edit.tsx", id: "c#2", source: "captions" }]);
  expect(l.fixed).toBe(1);
  expect(l.blamed).toEqual({ "source sound": 1, "step cut": 1 });
});
