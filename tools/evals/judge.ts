// The judges: models that score finished cuts OFFLINE against a rubric, for evals, replays and GEPA only. A judge never
// runs inside a run, is never a gate in raea check (check.feature CK4) and is never called or chosen by an agent: this
// file is its one caller. The plan's three layers stand: rules are raea check, taste is a person's blind picks, and a
// judge's answers count only as far as they agree with those picks and with the person's notes.
//
// The rubric's dead_air isn't a judge's: raea check's air-gap measure answers it (deadAir: the airgaps check's own
// arithmetic, sdk/check packs/hook.ts, on the cut's words and levels, kept in the pack), so no model is asked it.
//
// One interface, every judge behind it: a judge is an id of the zoo key raea/evals (zoo/ids.tsv), asked through its
// own CLI on its subscription (codex, antigravity, claude) or OpenRouter. The questions are the zoo functions cut.judge
// (one cut, item by item of the rubric) and cut.pair (two cuts of one brief, asked in both orders: a flip is "same").
// The rubric's one copy is cut.judge's answer fields (their descriptions). Each answer row says its version.
//
//   bun tools/evals/judge.ts prep VIDEO -o PACK [--brief TEXT|@FILE] [--refs TEXT|@FILE] [--every 1.5]
//   bun tools/evals/judge.ts rubric PACK... --by codex|antigravity|claude|openrouter [--out ANSWERS.jsonl] [--jobs N]
//     (a pack the judge has answered in ANSWERS.jsonl already is skipped, so a stopped run resumes)
//   bun tools/evals/judge.ts pair PACK_A PACK_B --by JUDGE [--out ANSWERS.jsonl]
//   bun tools/evals/judge.ts agree EXPECTED.json|PICKS.jsonl ANSWERS.jsonl
//   bun tools/evals/judge.ts post ANSWERS.jsonl --project ID --workspace WS --key @FILE [--run RESPONSE] [--api URL]
//     (each pack's answers kept on the project's run in raea cloud, shown beside the notes on it, read-only there: the
//      pack's video named as the run's piece; --key @FILE reads a staff or workspace key from a file, or from
//      <(security find-generic-password -s raea-cloud-prod-staff-key -w))
//   (every judging verb also takes --agy CMD: the command that runs Antigravity, default `antigravity`; its Google
//    sign-in lives on the boxes, so a wrapper runs it there in a scratch home, never in a live thread)
//
// A pack is a folder: pack.json (the brief, references, word timings, loudness, shot changes) and its contact sheets (a
// frame every --every seconds, 12 to a sheet, each cell's time in pack.json), read from the cut with raea (media still,
// sheet, loudness, cuts; words: VIDEO.words.json, else `raea words`). EXPECTED.json is an eval's expected answers,
// {pack: {item: "yes"|"no"}}, read from a person's notes on those cuts; PICKS.jsonl holds a person's blind picks,
// {a: PACK, b: PACK, pick: "a"|"b"|"same"} a line.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { levels } from "../../sdk/check/src/media.ts";
import { hookAndGaps, type HookFinding } from "../../sdk/check/src/packs/hook.ts";
import { cutJudgeFn, cutPairFn, type CutJudgeOut, type CutPairOut } from "../../zoo/fns.ts";
import { raea } from "../../zoo/ids.ts";
import { call, textSender, type Called, type Fn } from "../../zoo/providers/fns.ts";

type J = Record<string, any>;
export type Word = { text: string; start: number; end: number };
export type Pack = {
  video: string; seconds: number; brief: string; references: string;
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
  p.sheets.map((s, i) => `sheet ${first + i}, file sheet-${first + i}.jpg: ${s.at.map(mmss).join(", ")}`).join("\n");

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

// --- the judges: each an id of raea/evals, asked through its own CLI with the function's prompt, schema and sheets

/** A child process with a budget: over it, it's stopped and the call fails (fail fast, never a hang). */
function spawned(cmd: string, args: string[], stdin: string, cwd: string, budgetMs: number): Promise<string> {
  return new Promise((ok, fail) => {
    const p = spawn(cmd, args, { cwd, stdio: ["pipe", "pipe", "pipe"], timeout: budgetMs, killSignal: "SIGKILL" });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", fail);
    p.on("close", (code, signal) =>
      code === 0 ? ok(out) : fail(new Error(signal === "SIGKILL" ? `${cmd}: over its ${budgetMs / 1000} s budget` : `${cmd} exited ${code}: ${(err || out).trim().split("\n").slice(-3).join(" | ")}`)));
    p.stdin.end(stdin);
  });
}

const BUDGET = 20 * 60_000;
/** The command that runs Antigravity (--agy). */
let agy = "antigravity";

type Cli = (o: { system: string; question: string; schema: string; files: string[]; dir: string }) => Promise<string>;
/** A `send` for a judge's CLI: the request's sheets written as files (sheet-N.jpg, as the frames text names them) into
 *  a folder of their own, the answer's schema beside them, and the conversation asked as fns.ts's textSender asks it. */
const cliSender = (cli: Cli) => async (body: J) => {
  const dir = mkdtempSync(path.join(tmpdir(), "judge-"));
  try {
    const parts = (body.messages as J[]).flatMap((m) => (Array.isArray(m.content) ? m.content : []));
    const files = parts.filter((p) => p.type === "image_url").map((p, i) => {
      const f = path.join(dir, `sheet-${i + 1}.jpg`);
      writeFileSync(f, Buffer.from(String(p.image_url.url).split(",")[1], "base64"));
      return f;
    });
    const schema = path.join(dir, "schema.json");
    writeFileSync(schema, JSON.stringify(body.response_format?.json_schema?.schema ?? {}));
    return await textSender((system, question) => cli({ system, question, schema, files, dir }))(body);
  } finally { rmSync(dir, { recursive: true, force: true }); }
};

export const JUDGES: Record<string, { model: string; send?: (body: J) => Promise<J> }> = {
  codex: {
    model: raea.evals.openai_codex,
    send: cliSender(async ({ system, question, schema, files, dir }) => {
      const last = path.join(dir, "answer.txt");
      await spawned("codex", ["exec", "-m", raea.evals.openai_codex, "-c", 'model_reasoning_effort="xhigh"', "--skip-git-repo-check", "--ephemeral", "-s", "read-only",
        "-C", dir, ...files.flatMap((f) => ["-i", f]), "--output-schema", schema, "-o", last, "-"], `${system}\n\n${question}`, dir, BUDGET);
      return readFileSync(last, "utf8");
    }),
  },
  claude: {
    model: raea.evals.anthropic_claude,
    send: cliSender(async ({ system, question, schema, dir }) => {
      const out = JSON.parse(await spawned("claude", ["-p", "--model", raea.evals.anthropic_claude, "--output-format", "json", "--tools", "Read", "--add-dir", dir,
        "--disable-slash-commands", "--system-prompt", system, "--json-schema", readFileSync(schema, "utf8")], question, dir, BUDGET));
      return out.structured_output ? JSON.stringify(out.structured_output) : String(out.result ?? "");
    }),
  },
  antigravity: {
    model: raea.evals.gemini_antigravity,
    send: cliSender(async ({ system, question, schema, dir }) => {
      // its print mode takes the prompt as -p's value, not from stdin
      const out = await spawned(agy, ["--model", raea.evals.gemini_antigravity, "--add-dir", dir, "--json-schema", schema,
        "--disable-slash-commands", "--output-format", "json", "-p", `${system}\n\n${question}`], "", dir, BUDGET);
      const j = JSON.parse(out.trim().split("\n").pop() ?? "{}");
      if (j.status !== "SUCCESS") throw new Error(`antigravity: ${j.status ?? "no status"}: ${String(j.response ?? out).slice(0, 300)}`);
      return j.structured_output ? JSON.stringify(j.structured_output) : String(j.response ?? "");
    }),
  },
  openrouter: { model: raea.evals.openrouter },
};

function judgeOf(by: string) {
  const j = JUDGES[by];
  if (!j) throw new Error(`judge: --by ${by} isn't one of ${Object.keys(JUDGES).join(", ")}`);
  return j;
}
const ask = <O>(fn: Fn<J, O>, input: J, attach: J[], by: string): Promise<Called<O>> => {
  const j = judgeOf(by);
  return call(fn, input, { model: j.model, attach, title: `evals judge ${fn.id}`, ...(j.send ? { send: j.send } : {}) });
};

/** One cut held to the rubric: by one judge, and its dead_air by raea check. */
export async function rubric(dir: string, by: string): Promise<Called<CutJudgeOut & { dead_air: ReturnType<typeof deadAir> }>> {
  const p = readPack(dir), dead_air = deadAir(p);
  const c = await ask<CutJudgeOut>(cutJudgeFn as Fn<J, CutJudgeOut>, { rubric: RUBRIC, brief: p.brief, references: p.references, frames: framesText(p), transcript: transcriptText(p.words), sound: soundText(p) }, images(p), by);
  return { ...c, out: { ...c.out, dead_air } };
}

/** Two cuts of one brief, asked A-then-B and B-then-A: the pick when both orders agree, else "same" (a flip). */
export async function pair(dirA: string, dirB: string, by: string) {
  const [a, b] = [readPack(dirA), readPack(dirB)];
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
    if (want === "same") continue;
    t.of++;
    if (r.better === want) t.agreed++;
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
  const valued = new Set(["-o", "--brief", "--refs", "--every", "--by", "--out", "--jobs", "--agy", "--project", "--run", "--workspace", "--key", "--api"]);
  const free = rest.filter((x, i) => !x.startsWith("-") && !valued.has(rest[i - 1]));
  const textArg = (k: string, d: string) => { const v = flag(k, d); return v.startsWith("@") ? readFileSync(v.slice(1), "utf8").trim() : v; };
  const record = (row: J) => { const out = flag("--out"); if (out) appendFileSync(out, JSON.stringify(row) + "\n"); };
  agy = flag("--agy", agy);
  if (cmd === "prep") {
    const p = prep(free[0], flag("-o"), textArg("--brief", "(none)"), textArg("--refs", "(none)"), Number(flag("--every", "1.5")));
    console.log(`prep: ${p.video}, ${p.seconds.toFixed(1)} s, ${p.sheets.length} sheets, ${p.words.length} words, ${p.airgaps?.length ?? 0} air gaps -> ${flag("-o")}`);
  } else if (cmd === "rubric") {
    // a pack this judge has answered in --out already is skipped: a stopped run resumes
    const by = flag("--by"), out = flag("--out");
    const answered = new Set(out && existsSync(out) ? lines(out).filter((r) => r.kind === "rubric" && r.by === by && r.out).map((r) => name(r.pack)) : []);
    const todo = free.filter((d) => !answered.has(name(d)));
    judgeOf(by);
    await Promise.all(Array.from({ length: Number(flag("--jobs", "1")) }, async () => {
      for (let dir = todo.shift(); dir; dir = todo.shift()) {
        const t0 = Date.now();
        try {
          const c = await rubric(dir, by);
          record({ kind: "rubric", pack: dir, by, model: c.model, version: c.version, out: c.out, usd: c.usd, secs: (Date.now() - t0) / 1000 });
          console.log(`${by} ${name(dir)}: ${ITEMS.map((k) => `${k} ${(c.out as J)[k].answer}`).join(", ")}`);
        } catch (e) {
          record({ kind: "rubric", pack: dir, by, error: (e as Error).message, secs: (Date.now() - t0) / 1000 });
          console.log(`${by} ${name(dir)}: FAILED ${(e as Error).message}`);
        }
      }
    }));
  } else if (cmd === "pair") {
    const by = flag("--by"), r = await pair(free[0], free[1], by);
    record({ kind: "pair", a: free[0], b: free[1], by, model: r.ab.model, version: r.ab.version, rubric: cutJudgeFn.version, better: r.better, flip: r.flip, ab: r.ab.out, ba: r.ba.out });
    console.log(`${by}: ${r.better}${r.flip ? " (the two orders disagreed)" : ""}`);
  } else if (cmd === "agree" && free[0]?.endsWith(".jsonl")) {
    const rows = lines(free[1]).filter((r) => r.kind === "pair" && r.better) as Parameters<typeof agreePicks>[1];
    for (const [by, t] of Object.entries(agreePicks(lines(free[0]) as Parameters<typeof agreePicks>[0], rows)))
      console.log(`${by}: picked the person's side in ${t.agreed} of ${t.of} pairs they picked a side in; its two orders disagreed in ${t.flips} of ${t.asked}`);
  } else if (cmd === "agree") {
    const rows = lines(free[1]).filter((r) => r.kind === "rubric" && r.out) as Parameters<typeof agree>[1];
    for (const [by, t] of Object.entries(agree(JSON.parse(readFileSync(free[0], "utf8")), rows)))
      console.log(`${by}: ${t.agreed} of ${t.of} items as expected; flagged ${t.flaggedNo} of the ${t.ofNo} the notes flag${t.misses.length ? `; missed: ${t.misses.join("; ")}` : ""}`);
  } else if (cmd === "post") {
    const project = flag("--project"), run = flag("--run"), key = textArg("--key", "");
    if (!project || !key || !flag("--workspace")) throw new Error("judge.ts post ANSWERS.jsonl --project ID --workspace WS --key @FILE");
    const res = await fetch(`${flag("--api", "https://api.raea.cloud")}/v1/projects/${encodeURIComponent(project)}/scores${run ? `?run=${encodeURIComponent(run)}` : ""}`, {
      method: "POST", headers: { authorization: `Bearer ${key}`, "x-raea-workspace": flag("--workspace"), "content-type": "application/json" }, body: JSON.stringify({ rows: scoreRows(lines(free[0])) }),
    });
    const j = (await res.json()) as J;
    if (!res.ok) throw new Error(`raea cloud: ${res.status} ${j.error?.message ?? ""}`);
    console.log(`post: ${j.rows.length} scores kept on ${project}'s run ${j.run}`);
  } else {
    console.error("judge.ts prep VIDEO -o PACK | rubric PACK... --by JUDGE | pair A B --by JUDGE | agree EXPECTED.json|PICKS.jsonl ANSWERS.jsonl | post ANSWERS.jsonl --project ID --workspace WS --key @FILE");
    process.exit(2);
  }
}
