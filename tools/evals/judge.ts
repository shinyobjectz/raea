// The judges: models that score finished cuts OFFLINE against a rubric, for evals, replays and GEPA only. A judge never
// runs inside a run, is never a gate in raea check (check.feature CK4) and is never called or chosen by an agent: this
// file is its one caller. The plan's three layers stand: rules are raea check, taste is a person's blind picks, and a
// judge's answers count only as far as they agree with those picks and with the person's notes.
//
// The rubric's dead_air isn't a judge's: raea check's air-gap measure answers it (deadAir: the airgaps check's own
// arithmetic, sdk/check packs/hook.ts, on the cut's words and levels, kept in the pack), so no model is asked it.
//
// One interface, every judge behind it: a judge is an id of the zoo key raea/evals (zoo/ids.tsv), asked on its
// subscription (codex, antigravity, claude) or OpenRouter. A subscription judge is asked through raea cloud: the
// sign-in a workspace connected once (Settings › Models), as that workspace's agent (Codex, Antigravity, Claude Code) on
// whichever of its boxes is up, the path a run's agent takes (POST /v1/settings/models/ask), so no sign-in lives on a
// box or this machine for it, and no eval depends on one box. While it answers, its box counts as busy as it does for a
// run (an agent's socket open), and no longer. The questions are the zoo functions cut.judge
// (one cut, item by item of the rubric) and cut.pair (two cuts of one brief, asked in both orders: a flip is "same").
// The rubric's one copy is cut.judge's answer fields (their descriptions). Each answer row says its version.
//
// Each question names its purpose, the call's title ("evals cut.pair"): raea cloud keeps a subscription judge's answer
// as a run's model use tagged with it, and an OpenRouter judge's cost goes to antsy spend as the layer's. Before each
// batch (a rubric or a pair) the layer's month is read (spend.ts: raea cloud's evals share plus that hosted spend, so
// --key is needed) and a batch at or over the month's cap doesn't start.
//
//   bun tools/evals/judge.ts prep VIDEO -o PACK [--brief TEXT|@FILE] [--refs TEXT|@FILE] [--every 1.5]
//   bun tools/evals/judge.ts rubric PACK... --by codex|antigravity|claude|openrouter [--out ANSWERS.jsonl] [--jobs N]
//     (a pack the judge has answered in ANSWERS.jsonl already is skipped, so a stopped run resumes)
//   bun tools/evals/judge.ts pair PACK_A PACK_B --by JUDGE [--out ANSWERS.jsonl]
//   bun tools/evals/judge.ts agree EXPECTED.json|PICKS.jsonl ANSWERS.jsonl
//   bun tools/evals/judge.ts reflect --prompt FILE [--by claude|codex|antigravity]  (GEPA's reflection)
//   bun tools/evals/judge.ts post ANSWERS.jsonl --project ID --workspace WS --key @FILE [--run RESPONSE] [--api URL]
//     (each pack's answers kept on the project's run in raea cloud, shown beside the notes on it, read-only there: the
//      pack's video named as the run's piece; --key @FILE reads a staff or workspace key from a file, or from
//      <(security find-generic-password -s raea-cloud-prod-staff-key -w))
//   (rubric, pair and reflect also take --key @FILE, a workspace's key or raea's staff key, as post reads it: the month's spend
//    is read with it, and a subscription judge asks --workspace WS's sign-ins, default `default`, at --api URL)
//
// A pack is a folder: pack.json (the brief, references, word timings, loudness, shot changes) and its contact sheets (a
// frame every --every seconds, 12 to a sheet, each cell's time in pack.json), read from the cut with raea (media still,
// sheet, loudness, cuts; words: VIDEO.words.json, else `raea words`). EXPECTED.json is an eval's expected answers,
// {pack: {item: "yes"|"no"}}, read from a person's notes on those cuts; PICKS.jsonl holds a person's blind picks,
// {a: PACK, b: PACK, pick: "a"|"b"|"same"} a line.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { levels } from "../../sdk/check/src/media.ts";
import { hookAndGaps, type HookFinding } from "../../sdk/check/src/packs/hook.ts";
import { cutJudgeFn, cutPairFn, type CutJudgeOut, type CutPairOut } from "../../zoo/fns.ts";
import { raea } from "../../zoo/ids.ts";
import { say } from "../../zoo/prompts.ts";
import { call, FnError, textSender, type Called, type Fn } from "../../zoo/providers/fns.ts";
import { beforeSpending, cloud, cloudFlags, logSpend } from "./spend.ts";

type J = Record<string, any>;
export type Word = { text: string; start: number; end: number };
export type Pack = {
  video: string; seconds: number; brief: string; references: string;
  /** Optional observations in output seconds. Keep reviewer preferences, decisions and intent out of the blind input. */
  moments?: { start: number; end: number; source: "authored" | "measured" | "inferred"; observation: string }[];
  sheets: { file: string; at: number[] }[]; words: Word[];
  loudness: { lufs: number; true_peak_db: number }; shots: number[];
  /** raea check's air gaps between the words (the airgaps check's findings); absent in a pack made before them */
  airgaps?: HookFinding[];
};
const fields = cutJudgeFn.outSchema.properties as Record<string, J>;
const JUDGED = Object.keys(fields).filter((k) => k !== "worst");
/** The rubric's items: cut.judge's answer fields but `worst`, and dead_air, which raea check answers (deadAir). */
export const ITEMS = [...JUDGED, "dead_air"];
/** The rubric as both functions read it, from its one copy: the items a judge answers. */
export const RUBRIC = JUDGED.map((k) => `- ${k}: ${fields[k].description}`).join("\n");
/** a new line of the transcript at a pause between words this long or longer */
const PAUSE = 0.3;

const mmss = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

/** The rubric's dead_air, from raea check's air gaps: no with an error among them, yes with none, n/a when nobody
 *  speaks (fewer than three words: the check holds none). */
export function deadAir(p: Pick<Pack, "words" | "airgaps">): { reason: string; answer: "yes" | "no" | "n/a" } {
  if (p.words.length < 3) return { reason: "raea check: nobody speaks", answer: "n/a" };
  if (!p.airgaps) throw new Error("this pack was made before it kept raea check's air gaps: prep it again");
  const errors = p.airgaps.filter((g) => g.level === "error");
  const said = (gs: HookFinding[]) => gs.map((g) => g.says.split(":")[0]).join("; ");
  return errors.length ? { reason: `raea check: ${said(errors)}`, answer: "no" } : { reason: `raea check: no dead air${p.airgaps.length ? ` (warnings: ${said(p.airgaps)})` : ""}`, answer: "yes" };
}

/** What is said, a phrase a line (a new one at each pause), each with its start and end. */
export function transcriptText(words: Word[]): string {
  if (!words.length) return "(nobody speaks)";
  const lines: Word[][] = [[words[0]]];
  for (const [i, w] of words.slice(1).entries()) (w.start - words[i].end >= PAUSE ? lines.push([w]) : lines[lines.length - 1].push(w));
  return lines.map((l) => `${mmss(l[0].start)}-${mmss(l[l.length - 1].end)} ${l.map((w) => w.text).join(" ")}`).join("\n");
}

/** The measured sound. */
export function soundText(p: Pack): string {
  const gaps = p.airgaps ?? [];
  const ends = p.words.length ? `\nbefore the first word: ${p.words[0].start.toFixed(2)} s; after the last: ${(p.seconds - p.words[p.words.length - 1].end).toFixed(2)} s` : "";
  return [
    `${p.loudness.lufs} LUFS integrated, true peak ${p.loudness.true_peak_db} dB; ${p.seconds.toFixed(1)} s long${ends}`,
    `raea check's air gaps between words: ${gaps.length ? gaps.map((g) => `${g.level}: ${g.says.split(":")[0]}`).join("; ") : "none"}`,
    `shot changes: ${p.shots.length ? p.shots.map(mmss).join(", ") : "none"}`,
  ].join("\n");
}

/** What each sheet holds, numbered from `first` (a pair's B sheets follow A's), named by the file it's sent as. */
export const framesText = (p: Pack, first = 1) =>
  [
    ...p.sheets.map((s, i) => `sheet ${first + i}, file sheet-${first + i}.jpg: ${s.at.map(mmss).join(", ")}`),
    ...(p.moments ?? []).map(({ start, end, source, observation }) => {
      if (!(Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start < end && end <= p.seconds &&
          ["authored", "measured", "inferred"].includes(source) && typeof observation === "string" && observation.trim())) {
        throw new RangeError(say("evals.invalid_moment"));
      }
      return JSON.stringify({ start, end, source, observation });
    }),
  ].join("\n");

type Packed = Pack & { dir: string };
const readPack = (dir: string): Packed => ({ ...JSON.parse(readFileSync(path.join(dir, "pack.json"), "utf8")), dir });
const images = (p: Packed) =>
  p.sheets.map((s) => ({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${readFileSync(path.join(p.dir, s.file)).toString("base64")}` } }));

function run(cmd: string, args: string[]): string {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`${cmd} ${args.slice(0, 3).join(" ")}: ${(r.stderr || r.stdout).trim().split("\n").pop()}`);
  return r.stdout;
}
const raeaJson = (...args: string[]) => JSON.parse(run("raea", args));

/** A cut read into a pack: contact sheets, words, loudness, shot changes. */
export function prep(video: string, out: string, brief: string, references: string, every = 1.5): Pack {
  mkdirSync(out, { recursive: true });
  const probe = raeaJson("media", "probe", video), seconds = (probe.video?.duration ?? probe.duration) as number;
  const at = Array.from({ length: Math.max(1, Math.floor(seconds / every)) }, (_, i) => +(every / 2 + i * every).toFixed(2));
  // at most 12 to a sheet, spread evenly (raea media sheet refuses a sheet of one still)
  const per = Math.ceil(at.length / Math.ceil(at.length / 12)), sheets: Pack["sheets"] = [];
  for (let k = 0; k * per < at.length; k++) {
    const ts = at.slice(k * per, k * per + per), stills = ts.map((t) => path.join(out, `still-${t}.jpg`));
    ts.forEach((t, i) => run("raea", ["media", "still", video, "--at", String(t), "--width", "240", "-o", stills[i]]));
    const file = `sheet-${k + 1}.jpg`;
    run("raea", ["media", "sheet", ...stills, "--width", "240", "-o", path.join(out, file)]);
    stills.forEach((s) => rmSync(s));
    rmSync(path.join(out, `sheet-${k + 1}.labels.json`), { force: true });
    sheets.push({ file, at: ts });
  }
  const wordsFile = `${video.slice(0, video.length - path.extname(video).length)}.words.json`;
  if (!existsSync(wordsFile)) run("raea", ["words", video, "-o", wordsFile]);
  const words = (JSON.parse(readFileSync(wordsFile, "utf8")) as { text: string; start_ms: number; end_ms: number }[])
    .filter((w) => w.text.trim()).map((w) => ({ text: w.text.trim(), start: w.start_ms / 1000, end: w.end_ms / 1000 }));
  const loud = raeaJson("media", "loudness", video);
  const shots = (raeaJson("media", "cuts", video, "--threshold", "0.3").cuts as { at: number }[])
    .map((c) => c.at).filter((t, i, xs) => t > 0.1 && (i === 0 || t - xs[i - 1] > 0.1));
  const airgaps = hookAndGaps(words, levels(video).db).gaps;
  const pack: Pack = { video: path.basename(video), seconds, brief, references, sheets, words, loudness: { lufs: loud.lufs, true_peak_db: loud.true_peak_db }, shots, airgaps };
  writeFileSync(path.join(out, "pack.json"), JSON.stringify(pack, null, 1) + "\n");
  return pack;
}

// --- the judges: each an id of raea/evals, asked with the function's prompt, schema and sheets

/** what one answer may take: over it, raea cloud ends the agent and the call fails (fail fast, never a hang) */
const BUDGET_S = 20 * 60;

/** A `send` for a subscription judge: the workspace's own sign-in of `provider`, asked on `model` (and `effort`, its
 *  thought level) by raea cloud as its agent on one of the workspace's boxes, the request's sheets sent with the
 *  question in order, and the conversation asked as fns.ts's textSender asks it; raea cloud keeps the answer's use
 *  tagged `purpose`. raea cloud answers NDJSON: a line now and then while the agent works, then {text} or {error}. */
const cloudSender = (provider: "openai" | "google" | "claude", model: string, effort?: string) => async (body: J, purpose: string) => {
  const images = (body.messages as J[]).flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((p) => p.type === "image_url").map((p) => String(p.image_url.url));
  return textSender(async (system, question) => {
    const res = await fetch(`${cloud.api}/v1/settings/models/ask`, {
      method: "POST", signal: AbortSignal.timeout((BUDGET_S + 60) * 1000),
      headers: { authorization: `Bearer ${cloud.key}`, "x-raea-workspace": cloud.workspace, "content-type": "application/json" },
      body: JSON.stringify({ provider, model, ...(effort ? { effort } : {}), system, question, images, timeout_s: BUDGET_S, purpose }),
    });
    // (a refusal is one JSON error, before any line: no sign-in of that provider, no box, no --key)
    const said = res.ok ? (await res.text()).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as J) : [{ error: `${res.status} ${((await res.json().catch(() => ({}))) as J).error?.message ?? ""}` }];
    const last = said.at(-1);
    if (typeof last?.text !== "string") throw new Error(`raea cloud (${cloud.workspace}'s ${provider} sign-in, ${said[0]?.box ?? "no box"}): ${last?.error ?? "no answer"}`);
    return last.text;
  })(body);
};

export const JUDGES: Record<string, { model: string; send?: (body: J, purpose: string) => Promise<J> }> = {
  codex: { model: raea.evals.openai_codex, send: cloudSender("openai", raea.evals.openai_codex, "xhigh") },
  antigravity: { model: raea.evals.gemini_antigravity, send: cloudSender("google", raea.evals.gemini_antigravity) },
  claude: { model: raea.evals.anthropic_claude, send: cloudSender("claude", raea.evals.anthropic_claude) },
  openrouter: { model: raea.evals.openrouter },
};

/** `by`'s judge; with `signIn`, one asked on a workspace's sign-in through raea cloud (not OpenRouter) only */
function judgeOf(by: string, signIn = false) {
  const ok = Object.keys(JUDGES).filter((k) => !signIn || JUDGES[k].send);
  if (!ok.includes(by)) throw new Error(`judge: --by ${by} isn't one of ${ok.join(", ")}`);
  return JUDGES[by];
}
const ask = <O>(fn: Fn<J, O>, input: J, attach: J[], by: string): Promise<Called<O>> => {
  const j = judgeOf(by), title = `evals ${fn.id}`;
  return call(fn, input, { model: j.model, attach, title, ...(j.send ? { send: (b: J) => j.send!(b, title) } : {}) });
};

/** GEPA's reflection model: its prompt asked of the workspace's own `by` sign-in through raea cloud, the answer's text */
export async function reflect(prompt: string, by = "claude"): Promise<string> {
  const send = judgeOf(by, true).send!;
  await beforeSpending();
  return (await send({ messages: [{ role: "system", content: say("evals.reflect_system") }, { role: "user", content: prompt }] }, "evals reflect")).choices[0].message.content;
}

/** One cut held to the rubric: by one judge, and its dead_air by raea check. */
export async function rubric(dir: string, by: string): Promise<Called<CutJudgeOut & { dead_air: ReturnType<typeof deadAir> }>> {
  const p = readPack(dir), dead_air = deadAir(p);
  const c = await ask<CutJudgeOut>(cutJudgeFn as Fn<J, CutJudgeOut>, { rubric: RUBRIC, brief: p.brief, references: p.references, frames: framesText(p), transcript: transcriptText(p.words), sound: soundText(p) }, images(p), by);
  return { ...c, out: { ...c.out, dead_air } };
}

/** Two cuts of one brief, asked A-then-B and B-then-A: the pick when both orders agree, else "same" (a flip). */
export async function pair(dirA: string, dirB: string, by: string) {
  const [a, b] = [readPack(dirA), readPack(dirB)];
  if (a.brief !== b.brief || a.references !== b.references || !!a.moments?.length !== !!b.moments?.length)
    throw new Error(say("evals.mismatched_pair"));
  const side = (p: Packed, first: number) => `${framesText(p, first)}\n\nWhat is said:\n${transcriptText(p.words)}\n\nThe sound:\n${soundText(p)}`;
  const once = (x: Packed, y: Packed) =>
    ask<CutPairOut>(cutPairFn as Fn<J, CutPairOut>, { rubric: RUBRIC, brief: x.brief, references: x.references, a: side(x, 1), b: side(y, x.sheets.length + 1) }, [...images(x), ...images(y)], by);
  const ab = await once(a, b), ba = await once(b, a);
  const flipped = ba.out.better === "a" ? "b" : ba.out.better === "b" ? "a" : "same";
  return { better: ab.out.better === flipped ? ab.out.better : "same", flip: ab.out.better !== flipped, ab, ba };
}

const name = (p: string) => path.basename(p.replace(/\/$/, ""));
export type Agreement = { agreed: number; of: number; flaggedNo: number; ofNo: number; misses: string[] };

/** A judge's rubric answers against an eval's expected answers ({pack: {item: "yes"|"no"}}): how many items it answers
 *  as expected, and of the items expected "no" (what the person's notes flag), how many it flags too. */
export function agree(expected: Record<string, Record<string, string>>, rows: { pack: string; by: string; out: J }[]) {
  const by: Record<string, Agreement> = {};
  for (const r of rows) {
    const want = expected[name(r.pack)];
    if (!want || !r.out) continue;
    const t = (by[r.by] ??= { agreed: 0, of: 0, flaggedNo: 0, ofNo: 0, misses: [] });
    for (const [item, answer] of Object.entries(want)) {
      const got = r.out[item]?.answer;
      t.of++;
      if (got === answer) t.agreed++; else t.misses.push(`${name(r.pack)} ${item}: ${got}, expected ${answer}`);
      if (answer === "no") { t.ofNo++; if (got === "no") t.flaggedNo++; }
    }
  }
  return by;
}

/** A judge's pair answers against a person's blind picks: of the pairs the person picked a side in, how many the judge
 *  picked the same side in (a judge's "same" counts against it), and how often its two orders disagreed. */
export function agreePicks(picks: { a: string; b: string; pick: string }[], rows: { a: string; b: string; by: string; better: string; flip: boolean }[]) {
  const by: Record<string, { agreed: number; of: number; flips: number; asked: number }> = {};
  const key = (a: string, b: string) => `${name(a)}|${name(b)}`;
  const picked = new Map(picks.flatMap((p) => [[key(p.a, p.b), p.pick], [key(p.b, p.a), p.pick === "a" ? "b" : p.pick === "b" ? "a" : "same"]]));
  for (const r of rows) {
    const want = picked.get(key(r.a, r.b));
    if (!want) continue;
    const t = (by[r.by] ??= { agreed: 0, of: 0, flips: 0, asked: 0 });
    t.asked++;
    if (r.flip) t.flips++;
    if (want !== "a" && want !== "b") continue;
    t.of++;
    if (!r.flip && r.better === want) t.agreed++;
  }
  return by;
}

const lines = (f: string): J[] => readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

/** Rubric answers as raea cloud keeps a run's scores: a row per piece (the pack's video) and judge, its newest answer. */
export function scoreRows(rows: J[]): J[] {
  const newest = new Map<string, J>();
  for (const r of rows.filter((x) => x.kind === "rubric" && x.out)) newest.set(`${name(r.pack)}|${r.by}`, r);
  return [...newest.values()].map((r) => {
    const { worst, ...items } = r.out;
    return { piece: (JSON.parse(readFileSync(path.join(r.pack, "pack.json"), "utf8")) as Pack).video, by: r.by, model: r.model ?? null, version: r.version ?? null, items, worst: worst ?? null };
  });
}

if (import.meta.main) {
  const [cmd, ...rest] = process.argv.slice(2);
  const flag = (k: string, d = "") => (rest.includes(k) ? rest[rest.indexOf(k) + 1] : d);
  const valued = new Set(["-o", "--brief", "--refs", "--every", "--by", "--out", "--jobs", "--project", "--run", "--workspace", "--key", "--api", "--prompt"]);
  const free = rest.filter((x, i) => !x.startsWith("-") && !valued.has(rest[i - 1]));
  const textArg = (k: string, d: string) => { const v = flag(k, d); return v.startsWith("@") ? readFileSync(v.slice(1), "utf8").trim() : v; };
  const record = (row: J) => { const out = flag("--out"); if (out) appendFileSync(out, JSON.stringify(row) + "\n"); };
  cloudFlags(rest);
  if (cmd === "prep") {
    const p = prep(free[0], flag("-o"), textArg("--brief", "(none)"), textArg("--refs", "(none)"), Number(flag("--every", "1.5")));
    console.log(`prep: ${p.video}, ${p.seconds.toFixed(1)} s, ${p.sheets.length} sheets, ${p.words.length} words, ${p.airgaps?.length ?? 0} air gaps -> ${flag("-o")}`);
  } else if (cmd === "rubric") {
    // a pack this judge has answered in --out already is skipped: a stopped run resumes
    const by = flag("--by"), out = flag("--out");
    const answered = new Set(out && existsSync(out) ? lines(out).filter((r) => r.kind === "rubric" && r.by === by && r.out).map((r) => name(r.pack)) : []);
    const todo = free.filter((d) => !answered.has(name(d)));
    judgeOf(by);
    await beforeSpending();
    let usd = 0, asked = 0;
    await Promise.all(Array.from({ length: Number(flag("--jobs", "1")) }, async () => {
      for (let dir = todo.shift(); dir; dir = todo.shift()) {
        const t0 = Date.now();
        asked++;
        try {
          const c = await rubric(dir, by);
          usd += c.usd;
          record({ kind: "rubric", pack: dir, by, model: c.model, version: c.version, out: c.out, usd: c.usd, secs: (Date.now() - t0) / 1000 });
          console.log(`${by} ${name(dir)}: ${ITEMS.map((k) => `${k} ${(c.out as J)[k].answer}`).join(", ")}`);
        } catch (e) {
          if (e instanceof FnError) usd += e.usd;
          record({ kind: "rubric", pack: dir, by, error: (e as Error).message, secs: (Date.now() - t0) / 1000 });
          console.log(`${by} ${name(dir)}: FAILED ${(e as Error).message}`);
        }
      }
    }));
    logSpend(usd, `evals ${cutJudgeFn.id} (${JUDGES[by].model}), ${asked} packs`);
  } else if (cmd === "pair") {
    const by = flag("--by");
    judgeOf(by);
    await beforeSpending();
    const r = await pair(free[0], free[1], by);
    logSpend(r.ab.usd + r.ba.usd, `evals ${cutPairFn.id} (${r.ab.model}), 1 pair`);
    record({ kind: "pair", a: free[0], b: free[1], by, model: r.ab.model, version: r.ab.version, rubric: cutJudgeFn.version, better: r.better, flip: r.flip, ab: r.ab.out, ba: r.ba.out });
    console.log(`${by}: ${r.better}${r.flip ? " (the two orders disagreed)" : ""}`);
  } else if (cmd === "reflect") {
    process.stdout.write(await reflect(readFileSync(flag("--prompt"), "utf8"), flag("--by", "claude")));
  } else if (cmd === "agree" && free[0]?.endsWith(".jsonl")) {
    const rows = lines(free[1]).filter((r) => r.kind === "pair" && r.better) as Parameters<typeof agreePicks>[1];
    for (const [by, t] of Object.entries(agreePicks(lines(free[0]) as Parameters<typeof agreePicks>[0], rows)))
      console.log(`${by}: picked the person's side in ${t.agreed} of ${t.of} pairs they picked a side in; its two orders disagreed in ${t.flips} of ${t.asked}`);
  } else if (cmd === "agree") {
    const rows = lines(free[1]).filter((r) => r.kind === "rubric" && r.out) as Parameters<typeof agree>[1];
    for (const [by, t] of Object.entries(agree(JSON.parse(readFileSync(free[0], "utf8")), rows)))
      console.log(`${by}: ${t.agreed} of ${t.of} items as expected; flagged ${t.flaggedNo} of the ${t.ofNo} the notes flag${t.misses.length ? `; missed: ${t.misses.join("; ")}` : ""}`);
  } else if (cmd === "post") {
    const project = flag("--project"), run = flag("--run");
    if (!project || !cloud.key || !flag("--workspace")) throw new Error("judge.ts post ANSWERS.jsonl --project ID --workspace WS --key @FILE");
    const res = await fetch(`${cloud.api}/v1/projects/${encodeURIComponent(project)}/scores${run ? `?run=${encodeURIComponent(run)}` : ""}`, {
      method: "POST", headers: { authorization: `Bearer ${cloud.key}`, "x-raea-workspace": cloud.workspace, "content-type": "application/json" }, body: JSON.stringify({ rows: scoreRows(lines(free[0])) }),
    });
    const j = (await res.json()) as J;
    if (!res.ok) throw new Error(`raea cloud: ${res.status} ${j.error?.message ?? ""}`);
    console.log(`post: ${j.rows.length} scores kept on ${project}'s run ${j.run}`);
  } else {
    console.error("judge.ts prep VIDEO -o PACK | rubric PACK... --by JUDGE | pair A B --by JUDGE | agree EXPECTED.json|PICKS.jsonl ANSWERS.jsonl | reflect --prompt FILE [--by JUDGE] | post ANSWERS.jsonl --project ID --workspace WS --key @FILE");
    process.exit(2);
  }
}
