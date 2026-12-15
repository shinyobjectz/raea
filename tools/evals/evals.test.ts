// tools/evals' own arithmetic: the judges' reading of a cut and their agreement with a person, a candidate prompt's
// version, the loop's numbers from a run record, and the asks a stubbed raea cloud answers. No model is asked here.
import { expect, test } from "bun:test";
import { storyExtractFn } from "../../zoo/fns.ts";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { agree, agreePicks, framesText, type Pack, deadAir, ITEMS, JUDGES, RUBRIC, scoreRows, transcriptText } from "./judge.ts";
import { loop, type Entry } from "./loop.ts";
import { withSystem } from "./score.ts";
import { cloud, MONTH_CAP_USD, underCap } from "./spend.ts";
import { say } from "../../zoo/prompts.ts";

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

test("rubric answers posted as a run's scores: a row per piece and judge, its newest answer, the piece named by its video", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "evals-")), pack = path.join(dir, "st--cut");
  mkdirSync(pack);
  writeFileSync(path.join(pack, "pack.json"), JSON.stringify({ video: "cut_9x16.mp4" }));
  const out = (dead: string) => ({ hook: { answer: "yes", reason: "r" }, dead_air: { answer: dead, reason: "raea check" }, worst: "cut it" });
  const rows = scoreRows([
    { kind: "rubric", pack, by: "codex", model: "m", version: "v1", out: out("yes") },
    { kind: "rubric", pack: `${pack}/`, by: "codex", model: "m", version: "v2", out: out("no") },
    { kind: "rubric", pack, by: "claude", error: "over its budget" },
    { kind: "pair", a: pack, b: pack, by: "codex", better: "a" },
  ]);
  expect(rows).toEqual([{ piece: "cut_9x16.mp4", by: "codex", model: "m", version: "v2", items: { hook: { answer: "yes", reason: "r" }, dead_air: { answer: "no", reason: "raea check" } }, worst: "cut it" }]);
});

test("a subscription judge asks the workspace's own sign-in through raea cloud: its provider and model, the sheets in order", async () => {
  const body = { messages: [{ role: "system", content: "You compare." }, { role: "user", content: [{ type: "text", text: "Which?" }, { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA" } }, { type: "image_url", image_url: { url: "data:image/jpeg;base64,BBBB" } }] }] };
  const real = globalThis.fetch, asked: { url: string; init: RequestInit }[] = [];
  Object.assign(cloud, { key: "k", workspace: "default" });
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    asked.push({ url, init });
    return new Response('{"box":"raea-7","agent":"antigravity-acp"}\n{"waiting":20}\n{"text":"{\\"better\\": \\"a\\"}"}\n');
  }) as typeof fetch;
  try {
    const j = await JUDGES.antigravity.send!(body, "evals cut.pair");
    expect(j.choices[0].message.content).toBe('{"better": "a"}');
    expect(asked[0].url).toBe("https://api.raea.cloud/v1/settings/models/ask");
    expect((asked[0].init.headers as Record<string, string>)["x-raea-workspace"]).toBe("default");
    const sent = JSON.parse(String(asked[0].init.body));
    expect([sent.provider, sent.model, sent.system, sent.question.trim()]).toEqual(["google", JUDGES.antigravity.model, "You compare.", "Which?"]);
    expect(sent.images).toEqual(["data:image/jpeg;base64,AAAA", "data:image/jpeg;base64,BBBB"]);
    expect(sent.purpose).toBe("evals cut.pair");
    globalThis.fetch = (async () => new Response(`{"box":"raea-7","agent":"codex-acp"}\n{"error":"codex-acp doesn't offer the model x"}\n`)) as unknown as typeof fetch;
    await expect(JUDGES.codex.send!(body, "evals cut.pair")).rejects.toThrow(/raea-7.*doesn't offer the model x/);
    globalThis.fetch = (async () => Response.json({ error: { message: "this workspace has no Codex sign-in that works" } }, { status: 400 })) as unknown as typeof fetch;
    await expect(JUDGES.codex.send!(body, "evals cut.pair")).rejects.toThrow(/default's openai sign-in, no box\): 400 this workspace has no Codex/);
  } finally {
    globalThis.fetch = real;
    cloud.key = "";
  }
});

test("a batch starts under the month's cap: raea cloud's evals share plus the hosted spend, never the API price", async () => {
  const real = globalThis.fetch, asked: { url: string; init: RequestInit }[] = [], days: number[] = [];
  const month = (usd: number | null) => ({ month: { month: "2026-12", starts: "2026-12-01T00:00:00.000Z", evals: { object: "model_cost", usd, api_usd: 400, calls: 9, by_purpose: [] } } });
  let view: object = month(100);
  globalThis.fetch = (async (url: string, init: RequestInit) => { asked.push({ url, init }); return Response.json(view); }) as typeof fetch;
  const hosted = (d: number) => (days.push(d), 15.5);
  const now = Date.parse("2026-12-11T12:00:00Z"), c = { api: "https://api.raea.cloud", workspace: "default", key: "k" };
  try {
    const s = await underCap(c, hosted, now);
    expect([s.usd, s.cloud_usd, s.hosted_usd, s.api_usd, s.calls]).toEqual([115.5, 100, 15.5, 400, 9]);
    expect(asked[0].url).toBe("https://api.raea.cloud/v1/settings/models");
    expect((asked[0].init.headers as Record<string, string>)["x-raea-workspace"]).toBe("default");
    expect(days).toEqual([10.5]);
    view = month(MONTH_CAP_USD - 15.5);
    await expect(underCap(c, hosted, now)).rejects.toThrow(/\$120\.00 of the \$120 cap .*No batch starts/);
    view = month(null);
    expect((await underCap(c, hosted, now)).usd).toBe(15.5);
    await expect(underCap({ ...c, key: "" }, hosted, now)).rejects.toThrow(/--key/);
    globalThis.fetch = (async () => Response.json({ error: { message: "no such key" } }, { status: 401 })) as unknown as typeof fetch;
    await expect(underCap(c, hosted, now)).rejects.toThrow(/can't be read: 401 no such key/);
  } finally {
    globalThis.fetch = real;
  }
});

test("every entry point refuses before it spends at or over the month's cap: spend.ts check, score.ts, GEPA's reflection and optimize.py", async () => {
  // a stubbed raea cloud (the month, GET /v1/settings/models, and its ask, POST .../ask) and antsy ($15.50 under evals)
  const dir = mkdtempSync(path.join(tmpdir(), "evals-cap-")), seen: string[] = [], asked: Record<string, any>[] = [];
  let usd = 100;
  const server = Bun.serve({ port: 0, fetch: async (req) => {
    if (req.method === "POST") return asked.push(await req.json()), new Response('{"box":"raea-7","agent":"claude-code"}\n{"text":"be terse"}\n');
    seen.push(`${req.method} ${new URL(req.url).pathname} ${req.headers.get("authorization")} ${req.headers.get("x-raea-workspace")}`);
    return Response.json({ month: { month: "2026-12", starts: "2026-12-01T00:00:00.000Z", evals: { usd, api_usd: null, calls: 3 } } });
  } });
  writeFileSync(path.join(dir, "antsy"), `#!/bin/sh\necho '{"rows":[{"for":"evals","usd":15.5},{"for":"other","usd":99}]}'\n`, { mode: 0o755 });
  writeFileSync(path.join(dir, "key"), "k\n");
  writeFileSync(path.join(dir, "rows.jsonl"), "");
  writeFileSync(path.join(dir, "prompt.txt"), "Write a better instruction.");
  const flags = ["--key", `@${dir}/key`, "--workspace", "ws", "--api", `http://127.0.0.1:${server.port}`];
  const run = async (...cmd: string[]) => {
    const p = Bun.spawn(["sh", "-c", 'PATH="$0:$PATH" exec "$@"', dir, ...cmd, ...flags], { cwd: path.join(import.meta.dir, "../.."), stdout: "pipe", stderr: "pipe" });
    return { code: await p.exited, out: await new Response(p.stdout).text(), err: await new Response(p.stderr).text() };
  };
  const check = ["bun", "tools/evals/spend.ts", "check"], score = ["bun", "tools/evals/score.ts", "story.extract", "--rows", `${dir}/rows.jsonl`];
  const reflect = ["bun", "tools/evals/judge.ts", "reflect", "--prompt", `${dir}/prompt.txt`];
  // optimize.py's reflect(), as gepa calls it: judge.ts reflect, given the key on stdin and raea cloud's flags (its argv's)
  const py = ["python3", "-I", "-c", `import sys; sys.path.insert(0, "tools/evals"); import optimize as o; o.KEY = "k"; o.CLOUD = ["--key", "@/dev/stdin", *sys.argv[3:]]
print(o.reflect([{"role": "user", "content": "Write a better instruction."}]), end="")`];
  try {
    expect(await run(...check)).toEqual({ code: 0, out: "", err: expect.stringContaining("evals 2026-12: $115.50 of the $120 cap") });
    expect(seen).toEqual(["GET /v1/settings/models Bearer k ws"]);
    expect(JSON.parse((await run(...score)).out).done).toBe(0);
    for (const cmd of [reflect, py, [...reflect, "--by", "codex"]]) expect(await run(...cmd)).toMatchObject({ code: 0, out: "be terse" });
    expect(asked.map((a) => [a.provider, a.model, a.effort, a.purpose, a.system, a.question.trim()])).toEqual([
      ...[1, 2].map(() => ["claude", JUDGES.claude.model, undefined, "evals reflect", say("evals.reflect_system"), "Write a better instruction."]),
      ["openai", JUDGES.codex.model, "xhigh", "evals reflect", say("evals.reflect_system"), "Write a better instruction."]]);
    expect(await run(...reflect, "--by", "openrouter")).toMatchObject({ code: 1, err: expect.stringContaining("one of codex, antigravity, claude") });
    usd = MONTH_CAP_USD - 15.5;
    for (const cmd of [check, score, reflect, ["python3", "-I", "tools/evals/optimize.py", "compare", "story.extract", "--rows", dir, "--run-dir", `${dir}/out`]])
      expect(await run(...cmd)).toEqual({ code: 1, out: "", err: expect.stringMatching(/\$120\.00 of the \$120 cap.*No batch starts/) });
    expect([new Set(seen), asked.length]).toEqual([new Set(["GET /v1/settings/models Bearer k ws"]), 3]);
  } finally {
    server.stop(true);
  }
}, 60_000);

test("no preference, neither and insufficient evidence never count as picking either side", () => {
  for (const pick of ["same", "neither", "insufficient"]) {
    const rows = [{ a: "a", b: "b", better: "a", flip: false, by: "x" }, { a: "b", b: "a", better: "b", flip: true, by: "x" }];
    expect(agreePicks([{ a: "a", b: "b", pick }], rows).x).toEqual({ asked: 2, of: 0, agreed: 0, flips: 1 });
    expect(agreePicks([{ a: "a", b: "b", pick: "a" }], rows).x.agreed).toBe(1);
  }
});

test("timed evidence follows the cut without leaking labels, paths or preferences", () => {
  const pack: Pack = { video: "private.mp4", seconds: 5, brief: "", references: "", words: [], shots: [],
    loudness: { lufs: -16, true_peak_db: -1 }, sheets: [{ file: "private.jpg", at: [2] }] };
  const base = framesText(pack);
  const m = { source: "authored" as const, start: 1, end: 2, observation: "text moves", pick: "private" };
  const enriched = framesText({ ...pack, moments: [m] });
  expect(enriched.startsWith(base + "\n")).toBe(true);
  expect(enriched).toContain("text moves");
  expect(enriched).not.toContain("private");
  for (const end of [1, 6, NaN]) expect(() => framesText({ ...pack, moments: [{ ...m, end }] })).toThrow();
});
