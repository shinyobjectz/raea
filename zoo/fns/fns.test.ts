// The typed prompt functions' runtime (zoo/providers/fns.ts): each function's example renders to the request gen.py
// wrote (request.snap.json; providers/fns.rs's test reads the same file), and answers are read leniently and held to
// the schema. No model is asked.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ALL } from "../fns.ts";
import { canon, fill, type Fn, FnError, lenient, request, schemaErrors, versionOf } from "../providers/fns.ts";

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

test("a call on another model or other request fields than the row's reports a version that says so", () => {
  const fn = fns[0];
  expect(versionOf(fn)).toBe(fn.version);
  expect(versionOf(fn, { model: fn.model, params: fn.params })).toBe(fn.version);
  const other = versionOf(fn, { model: "some/other-model" });
  expect(other).toMatch(new RegExp(`^${fn.version}~[0-9a-f]{8}$`));
  expect(versionOf(fn, { params: { temperature: 0 } })).not.toBe(other);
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
