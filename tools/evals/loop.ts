// The loop's numbers, from run records (the plan's P1): what each render and raea check found, kept one JSON file per
// entry under a project's .raea/record/ (engine/core/facts/src/record.rs). Offline, a report, never a gate.
//
//   bun tools/evals/loop.ts RECORD_DIR... [--json]
//
// For each thing rendered or checked (an entry's `of`), in time order:
//   first-render pass   its first render had no error finding
//   check -> fix loops  the entries with an error before the first with none (null: never green)
//   carried             findings (error or warn) its last entry still has that an earlier one had: what no fix removed
//   fixed               findings an earlier entry had and its last hasn't
// and, over every entry, each finding the first time it was seen, counted by what it blames: the entry's step when the
// record says one (`step`), else the check source that found it.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

type Finding = { id: string; source: string; severity: "error" | "warn" | "note"; step?: string };
export type Entry = { id: string; at: number; by: string; of: string; kind?: string; findings: Finding[]; step?: string };
export type Loop = {
  things: number; renders: number; checks: number;
  firstRender: { passed: number; of: number };
  loopsToGreen: { of: string; loops: number | null }[];
  carried: { of: string; id: string; source: string }[];
  fixed: number;
  blamed: Record<string, number>;
};

const bad = (f: Finding) => f.severity === "error" || f.severity === "warn";

export function loop(entries: Entry[]): Loop {
  const byOf = new Map<string, Entry[]>();
  for (const e of [...entries].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))) byOf.set(e.of, [...(byOf.get(e.of) ?? []), e]);
  const out: Loop = { things: byOf.size, renders: 0, checks: 0, firstRender: { passed: 0, of: 0 }, loopsToGreen: [], carried: [], fixed: 0, blamed: {} };
  const seen = new Set<string>();
  for (const [of, es] of byOf) {
    const renders = es.filter((e) => e.by === "raea render");
    out.renders += renders.length;
    out.checks += es.length - renders.length;
    if (renders.length) {
      out.firstRender.of++;
      if (!renders[0].findings.some((f) => f.severity === "error")) out.firstRender.passed++;
    }
    const green = es.findIndex((e) => !e.findings.some((f) => f.severity === "error"));
    out.loopsToGreen.push({ of, loops: green < 0 ? null : green });
    const last = es[es.length - 1], before = new Set(es.slice(0, -1).flatMap((e) => e.findings.filter(bad).map((f) => f.id)));
    const now = new Set(last.findings.filter(bad).map((f) => f.id));
    out.carried.push(...last.findings.filter((f) => bad(f) && before.has(f.id)).map((f) => ({ of, id: f.id, source: f.source })));
    out.fixed += [...before].filter((id) => !now.has(id)).length;
    for (const e of es) for (const f of e.findings.filter(bad)) {
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      const step = f.step ?? e.step, blame = step ? `step ${step}` : `source ${f.source}`;
      out.blamed[blame] = (out.blamed[blame] ?? 0) + 1;
    }
  }
  return out;
}

export const readRecord = (dir: string): Entry[] =>
  readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(path.join(dir, f), "utf8")) as Entry);

if (import.meta.main) {
  const dirs = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  for (const dir of dirs) {
    const l = loop(readRecord(dir));
    if (process.argv.includes("--json")) { console.log(JSON.stringify({ record: dir, ...l })); continue; }
    const green = l.loopsToGreen.filter((x) => x.loops !== null).map((x) => x.loops as number);
    console.log(`${dir}: ${l.things} things, ${l.renders} renders, ${l.checks} checks
  first-render pass ${l.firstRender.passed} of ${l.firstRender.of}
  check -> fix loops: ${green.length ? `mean ${(green.reduce((a, b) => a + b, 0) / green.length).toFixed(2)}, most ${Math.max(...green)}` : "none green"}${l.loopsToGreen.some((x) => x.loops === null) ? `; never green: ${l.loopsToGreen.filter((x) => x.loops === null).map((x) => x.of).join(", ")}` : ""}
  findings carried ${l.carried.length}${l.carried.length ? ` (${l.carried.map((c) => `${c.source} in ${c.of}`).join(", ")})` : ""}, fixed ${l.fixed}
  blamed: ${Object.entries(l.blamed).map(([k, n]) => `${k} ${n}`).join(", ") || "nothing found"}`);
  }
}
