// The typed prompt functions' runtime (zoo/providers/fns.ts): each function's example renders to the request gen.py
// wrote (request.snap.json; providers/fns.rs's test reads the same file), and answers are read leniently and held to
// the schema. No model is asked.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ALL } from "../fns.ts";
import { call, canon, fill, textSender, type Fn, FnError, lenient, lines, request, schemaErrors, versionOf } from "../providers/fns.ts";

const fns = ALL as readonly Fn<Record<string, unknown>, unknown>[];

describe("request snapshots", () => {
  for (const fn of fns) {
    test(fn.id, () => {
      const snap = JSON.parse(readFileSync(join(import.meta.dir, fn.id, "request.snap.json"), "utf8"));
      expect(canon(request(fn, fn.example))).toBe(canon(snap));
      expect(fn.version).toMatch(new RegExp(`^${fn.id.replace(".", "\\.")}@[0-9a-f]{12}$`));
    });
  }
});

test("an input off in.schema.json is refused before anything is sent", () => {
  expect(() => request(fns[0], {})).toThrow(FnError);
});

test("answers are read leniently and held to the schema", () => {
  expect(lenient('```json\n{"a": 1}\n```')).toEqual({ a: 1 });
  expect(lenient('Here: {"a": [2]} done')).toEqual({ a: [2] });
  expect(lenient("no json")).toBeUndefined();
  const s = { type: "object", additionalProperties: false, required: ["a"], properties: { a: { anyOf: [{ type: "string" }, { type: "array", items: { type: "integer", maximum: 3 } }] } } };
  expect(schemaErrors({ a: [1, 3] }, s)).toEqual([]);
  expect(schemaErrors({ a: [4], b: 1 }, s)).toEqual(["$.a[0]: 4 is over 3", "$: b isn't one of its fields"]);
  expect(schemaErrors({}, s)).toEqual(["$: needs a"]);
  expect(fill("x {{a}} {{b}} {{ c }}", { a: "t", b: { z: 1, y: [true] } })).toBe('x t {"y":[true],"z":1} {{ c }}');
  expect(() => fill("{{gone}}", {})).toThrow();
});

test("a lines function's answer is each line's object, in order, each held to the schema, and asked for with no response format", async () => {
  expect(lines('```json\n{"t": 1},\nnot one\n{"t": 2}\n```')).toEqual([{ t: 1 }, { t: 2 }]);
  expect(lines("no json")).toBeUndefined();
  const fn = { ...fns[0], output: "lines", outSchema: { type: "object", required: ["t"], properties: { t: { type: "integer" } } } } as Fn<Record<string, unknown>, unknown>;
  const body = request(fn, fn.example);
  expect(body.response_format).toBeUndefined();
  const asked: string[] = [];
  const send = async (b: Record<string, unknown>) => {
    asked.push(JSON.stringify(b.messages));
    return { choices: [{ message: { content: asked.length === 1 ? '{"t": "one"}\n{"t": 2}' : '{"t": 1}\n{"t": 2}' } }] };
  };
  const r = await call(fn, fn.example, { send, model: "a stand-in" });
  expect(r.out).toEqual([{ t: 1 }, { t: 2 }]);
  expect(asked[1]).toContain("$[0].t: expected integer");
});

test("a call on another model or other request fields than the row's reports a version that says so", () => {
  const fn = fns[0];
  expect(versionOf(fn)).toBe(fn.version);
  expect(versionOf(fn, { model: fn.model, params: fn.params })).toBe(fn.version);
  const other = versionOf(fn, { model: "some/other-model" });
  expect(other).toMatch(new RegExp(`^${fn.version}~[0-9a-f]{8}$`));
  expect(versionOf(fn, { params: { temperature: 0 } })).not.toBe(other);
});

test("what the model looks at goes after the user message's text, and the version is the function's", () => {
  const fn = fns.find((f) => f.id === "library.tag")!;
  const picture = { type: "image_url", image_url: { url: "data:image/webp;base64,AAAA" } };
  const body = request(fn, fn.example, { attach: [picture] }) as { messages: { content: unknown }[] };
  expect(body.messages[1].content).toEqual([{ type: "text", text: fill(fn.user, fn.example as Record<string, unknown>) }, picture]);
  expect(request(fn, fn.example).messages).toEqual((request(fn, fn.example, { attach: [] }) as { messages: unknown }).messages);
});

test("a caller's own sender answers in OpenRouter's place, re-asked like it, and the version names who answered", async () => {
  const fn = fns.find((f) => f.id === "agent.review")!;
  const asked: unknown[] = [];
  const answers = ["Looks fine to me.", '{"decision": "approve", "note": "On brief."}'];
  const send = async (body: Record<string, unknown>) => (asked.push(body), { choices: [{ message: { content: answers.shift() } }] });
  const r = await call(fn, fn.example, { send, model: "box:claude" });
  expect(r.out).toEqual({ decision: "approve", note: "On brief." });
  expect(r.tries).toBe(2);
  expect(r.model).toBe("box:claude");
  expect(r.version).toMatch(new RegExp(`^${fn.version}~[0-9a-f]{8}$`));
  expect(asked).toHaveLength(2);
});

test("an asker that takes text gets the system, then the talk so far with each earlier answer marked", async () => {
  const fn = fns.find((f) => f.id === "agent.review")!;
  const seen: [string, string][] = [];
  const answers = ["no json here", '{"decision": "changes", "note": "Put the carton last."}'];
  const r = await call(fn, fn.example, { send: textSender(async (system, q) => (seen.push([system, q]), answers.shift()!)), model: "box:claude" });
  expect(r.out).toEqual({ decision: "changes", note: "Put the carton last." });
  expect(seen[0][0]).toStartWith("You are Brand Keeper");
  expect(seen[1][1]).toContain("Your answer was:\nno json here");
  expect(seen[1][1]).toContain("That answer has problems:");
});

describe("failure sets", () => {
  // a held-out row's failure kept where an optimizer reads it would tune the prompt on its test set
  test("no function keeps a test row's failure", () => {
    for (const f of fns) {
      let text = "";
      try { text = readFileSync(join(import.meta.dir, f.id, "failures.jsonl"), "utf8"); } catch { continue; }
      const test = text.split("\n").filter(Boolean).filter((l) => JSON.parse(l).split === "test");
      expect(test.length, `${f.id}/failures.jsonl holds ${test.length} test rows`).toBe(0);
    }
  });
});
