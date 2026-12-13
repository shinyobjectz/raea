// A motion library for a body: clip files on its skeleton (SOMA's), an index of what each clip is, and what is built
// from them for the matcher (integrations/character/specs/character.feature CH10, CH12; integrations/character/specs/clips.feature).
//
//   bun sdk/raea/tools/library.ts kimodo SKELETON.json OUT CLIP.json...
//                                                                Kimodo's clips (raea make motion's) as one clip file
//                                                                on the body, OUT/kimodo/<first clip>.json
//   bun sdk/raea/tools/library.ts index OUT
//   bun sdk/raea/tools/library.ts tables SKELETON.json OUT    each clip file's per-frame table (FILE.table.json)
//   bun sdk/raea/tools/library.ts styles SKELETON.json OUT    every clip's style, a second every half second
//                                                                (OUT/styles.json), and each clip's mean (OUT/means.json)
//   bun sdk/raea/tools/library.ts db SKELETON.json OUT [--max N] [--to FILE]
//                                                                every clip in the index as one motion database
//                                                                (OUT/motion.db: integrations/character/specs/clips.feature, src/clips.ts)
//
// A source is a folder of OUT holding clip files (OUT/<source>/*.json); each clip's label is its file's `label` for
// it, if it has one (a Kimodo clip's is its prompt). The SOMA body is the one `raea make clothes` makes (SOMA's
// skeleton.json, with each joint's turn from bind to the T-pose); Kimodo's clips are on the same skeleton, so a clip
// is read joint for joint, nothing retargeted.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { readClips, writeClips, type ClipFile } from "raea/clip";
import { libraryTable } from "raea/matching";
import { buildDb, type BuildClip } from "@raea/character/clips";
import { STYLE_KEYS, styleByLabel, styleTable, type StyleRow } from "raea/style";
import { clipOfTurns, type Skeleton, type TurnsClip } from "raea/character";

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

/** A Kimodo clip as raea make motion writes it (a TurnsClip); `prompt` is what was asked for. */
type KimodoClip = TurnsClip & { prompt?: string };

function kimodo(skel: Skeleton, out: string, files: string[]) {
  if (!files.length) throw new Error("library.ts kimodo: no clip files given");
  const clips = files.map((f) => ({ f, k: JSON.parse(readFileSync(f, "utf8")) as KimodoClip }));
  for (const { f, k } of clips) if (!k.names?.includes("Hips")) throw new Error(`${f}: not a Kimodo clip on SOMA's skeleton (no Hips among its names)`);
  const name = (f: string) => basename(f).replace(/(\.clip)?\.json$/, "");
  const file = writeClips(skel, clips.map(({ f, k }) => clipOfTurns(skel, name(f), k)));
  file.clips.forEach((c, i) => (c.label = clips[i].k.prompt ?? ""));
  mkdirSync(`${out}/kimodo`, { recursive: true });
  const to = `${out}/kimodo/${name(files[0])}.json`;
  writeFileSync(to, JSON.stringify(file));
  console.log(`${to}: ${clips.length} clips, ${clips.reduce((a, c) => a + c.k.turns.length, 0)} frames`);
}

const clipFile = (x: string) => x.endsWith(".json") && !x.endsWith(".table.json");

/** the sources: OUT's folders that hold clip files */
const sources = (out: string): string[] => readdirSync(out).filter((s) => statSync(`${out}/${s}`).isDirectory() && readdirSync(`${out}/${s}`).some(clipFile)).sort();

/** what each clip is: its source, file, label and length */
function index(out: string) {
  const rows: { name: string; source: string; file: string; label: string; frames: number; fps: number }[] = [];
  for (const src of sources(out)) {
    for (const f of readdirSync(`${out}/${src}`).filter(clipFile).sort()) {
      const file = JSON.parse(readFileSync(`${out}/${src}/${f}`, "utf8")) as ClipFile;
      for (const c of file.clips) rows.push({ name: c.name, source: src, file: `${src}/${f}`, label: c.label ?? "", frames: c.frames, fps: c.fps });
    }
  }
  writeFileSync(`${out}/index.json`, JSON.stringify({ clips: rows }, null, 1));
  const frames = rows.reduce((a, r) => a + r.frames, 0);
  console.log(`${out}/index.json: ${rows.length} clips, ${(frames / 30 / 3600).toFixed(2)} h`);
}

function clipFiles(out: string): string[] {
  return sources(out).flatMap((s) => readdirSync(`${out}/${s}`).filter(clipFile).sort().map((x) => `${out}/${s}/${x}`));
}

function tables(skel: Skeleton, out: string) {
  for (const f of clipFiles(out)) {
    const t = f.replace(/\.json$/, ".table.json");
    if (existsSync(t)) continue;
    const clips = readClips(JSON.parse(readFileSync(f, "utf8")) as ClipFile);
    writeFileSync(t, JSON.stringify(libraryTable(skel, clips)));
    console.log(`${t}: ${[...clips.values()].reduce((a, c) => a + c.frames, 0)} frames`);
  }
}

function styles(skel: Skeleton, out: string) {
  const ix = JSON.parse(readFileSync(`${out}/index.json`, "utf8")) as { clips: { name: string; label: string; file: string }[] };
  const labels = Object.fromEntries(ix.clips.map((c) => [c.name, c.label]));
  const rows: StyleRow[] = [];
  for (const f of clipFiles(out)) {
    const t = styleTable(skel, readClips(JSON.parse(readFileSync(f, "utf8")) as ClipFile), { labels });
    rows.push(...t.rows);
  }
  const round = (r: StyleRow) => ({ ...r, v: Object.fromEntries(STYLE_KEYS.map((k) => [k, +r.v[k].toFixed(4)])) });
  writeFileSync(`${out}/styles.json`, JSON.stringify({ keys: STYLE_KEYS, rows: rows.map(round) }));
  // each clip's mean (a walk and a stand differ more than styles do, so clips are kept apart rather than labels)
  const byMove = rows.map((r) => ({ ...r, label: r.clip }));
  const means = styleByLabel({ rows: byMove, mean: {} as any, sd: {} as any });
  writeFileSync(`${out}/means.json`, JSON.stringify(Object.fromEntries([...means].map(([k, v]) => [k, { label: labels[k], v: Object.fromEntries(STYLE_KEYS.map((s) => [s, +v[s].toFixed(4)])) }])), null, 1));
  console.log(`${out}/styles.json: ${rows.length} windows; ${out}/means.json: ${means.size} clips`);
}

function db(skel: Skeleton, out: string, args: string[]) {
  const ix = JSON.parse(readFileSync(`${out}/index.json`, "utf8")) as { clips: { name: string; source: string; file: string; label: string }[] };
  const max = +(flag(args, "--max") ?? Infinity), to = flag(args, "--to") ?? `${out}/motion.db`;
  const rows = ix.clips.slice(0, max);
  // clip file by clip file, each read once
  function* clips(): Generator<BuildClip> {
    const byFile = new Map<string, typeof rows>();
    for (const r of rows) byFile.set(r.file, [...(byFile.get(r.file) ?? []), r]);
    for (const [file, rs] of byFile) {
      const cs = readClips(JSON.parse(readFileSync(`${out}/${file}`, "utf8")) as ClipFile);
      for (const r of rs) { const clip = cs.get(r.name); if (clip) yield { ...r, clip }; else console.log(`${r.name}: not in ${file}`); }
    }
  }
  const bytes = buildDb(skel, clips(), (s) => console.log(s));
  writeFileSync(to, bytes);
  console.log(`${to}: ${(bytes.length / 1e6).toFixed(1)} MB`);
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === "index") index(rest[0]);
else if (cmd === "kimodo") kimodo(JSON.parse(readFileSync(rest[0], "utf8")) as Skeleton, rest[1], rest.slice(2));
else if (cmd === "db") db(JSON.parse(readFileSync(rest[0], "utf8")) as Skeleton, rest[1], rest.slice(2));
else if (cmd === "tables" || cmd === "styles") {
  const skel = JSON.parse(readFileSync(rest[0], "utf8")) as Skeleton;
  ({ tables, styles })[cmd](skel, rest[1]);
} else {
  console.error("usage: library.ts kimodo SKELETON.json OUT CLIP.json... | library.ts tables|styles|db SKELETON.json OUT [...] | library.ts index OUT");
  process.exit(2);
}
