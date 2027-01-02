// Offline authoring only. A suggested plan can be modified, ignored, or
// rendered again with a different palette. No listener runs by default.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, join, relative, resolve } from "../../path.ts";
import { RATE, wav } from "../../sound.ts";
import { samples as readAudio } from "../../ffmpeg.ts";
import { referenceTone, nearest, type ReferenceTone } from "./tone.ts";
import type { Direction } from "../foley.ts";
import { motion } from "./motion.ts";
import { blank, firstCue, propose, type Plan } from "./plan.ts";
import { composeScene, foreground, sceneRegions, type LayerNote } from "./scene.ts";
export { layerNote } from "./scene.ts";
import { collection } from "./library.ts";
import { openPalette, renderTrack, type Kit, type Stem } from "./perform.ts";

type Options = Direction & {
  library?: string[];
  on?: string;
  with?: string;
  seconds?: number;
  at?: number;
  seed?: number;
  takes?: number;
  replay?: string;
  take?: number;
  layers?: LayerNote[];
  stems?: boolean;
};
export type StemFile = { name: string; role: string; gainDb: number; src: string; part?: number };
export type Draft = {
  file: string;
  seed: number;
  plan: Plan;
  samples: Buffer;
  stems?: StemFile[];
  stemAudio?: string[];
};

function writeTake(
  dir: string,
  name: string,
  plan: Plan,
  kit: Kit,
  split: boolean,
  notes: string[],
) {
  const channels: Stem[] | undefined = split ? [] : undefined;
  const raw = wav(renderTrack(plan, kit, channels, notes));
  const file = join(dir, name + ".wav");
  writeFileSync(file, raw, { flag: "wx" });
  const stems: StemFile[] = [];
  const stemAudio: string[] = [];
  for (const [i, s] of (channels ?? []).entries()) {
    const src =
      name + "-" + (i + 1) + "-" + s.role.toLowerCase().replace(/[^a-z0-9]+/g, "-") + ".wav";
    try {
      const bytes = wav(s.channels);
      writeFileSync(join(dir, src), bytes, { flag: "wx" });
      stems.push({ role: s.role, name: s.name, gainDb: s.gainDb, src, part: s.part });
      // Allow exact, synchronized auditioning from file:// without a server.
      // Only explicit stem exports carry this data, only in listen.html.
      if ((channels?.length ?? 0) > 1)
        stemAudio.push(gzipSync(bytes.subarray(44), { level: 1 }).toString("base64"));
    } catch (e) {
      notes.push("Stem " + s.role + " · " + (e instanceof Error ? e.message : String(e)));
    }
  }
  return {
    file,
    plan,
    samples: raw.subarray(44),
    stems: stems.length ? stems : undefined,
    stemAudio: stemAudio.length === stems.length && stemAudio.length ? stemAudio : undefined,
  };
}
export async function draft(which: string, r: Options, dir: string, notes: string[]) {
  const data = r.replay
    ? (JSON.parse(readFileSync(r.replay, "utf8")) as {
        direction?: Direction;
        takes?: { plan?: Plan; seed?: number }[];
        palette?: { recordings?: Record<string, string> };
      })
    : undefined;
  const { file, palette } = collection(which, r.library, data?.palette?.recordings);
  const name = which === "builtin" ? which : relative(dir, file);
  if (data?.palette?.recordings && !r.library?.length)
    notes.push("Pass the original --library files to replay the project recordings.");
  function sources(kit: Kit) {
    const credits = join(dirname(file), "CREDITS.txt");
    const used = [...(kit.recordings?.keys() ?? [])].filter(
      (id) => palette.recordings?.has(id) && kit.recordings?.get(id) instanceof Float32Array,
    );
    const lines = new Set<string>();
    if ((kit.audio.length || kit.details) && existsSync(credits))
      lines.add(readFileSync(credits, "utf8"));
    for (const id of used) {
      const credit = palette.recordings?.get(id)?.credit;
      if (credit) lines.add(credit);
    }
    if (lines.size) writeFileSync(join(dir, "CREDITS.txt"), [...lines].join("\n\n"));
    return used.length
      ? Object.fromEntries(used.map((id) => [id, palette.recordings!.get(id)!.key]))
      : undefined;
  }
  if (data) {
    const take = data.takes?.[(r.take ?? 1) - 1];
    if (!take?.plan) throw Error("Choose a take with a plan using --take 1");
    const kit = await openPalette(file, [take.plan], palette);
    const made = [
      { ...writeTake(dir, "edited", take.plan, kit, !!r.stems, notes), seed: take.seed ?? 1 },
    ];
    return {
      made,
      suggestion: { file: name, cue: "edited plan", recordings: sources(kit) },
      direction: data.direction,
    };
  }
  const compareTiming = r.at === undefined && !r.tags?.timing && (r.takes ?? 1) > 1;
  const detail = !!palette.contact && (r.tags?.timing === "learned" || compareTiming);
  const picture = r.on
    ? await motion(
        resolve(r.on),
        0,
        r.seconds,
        detail,
        sceneRegions(r, r.layers),
        r.tags?.indicator ? [r.tags.indicator.trim().toLowerCase()] : [],
      )
    : blank(r.seconds ?? Math.max(2, (r.at ?? 0) / RATE + 1));
  if (!picture.rows.length) throw Error("No frames in the requested portion of the picture.");
  const seed = r.seed ?? 1;
  let reference: ReferenceTone | undefined;
  if (r.with && palette.scene?.tone && !/^(?:0|off|false|none)$/i.test(r.tags?.match ?? "")) {
    try {
      reference = referenceTone(palette, await readAudio(resolve(r.with), { seconds: 12 }));
      if (!reference) notes.push("No usable reference tone. Keeping the direction and motion.");
    } catch {
      notes.push("Could not read the reference tone. Keeping the direction and motion.");
    }
  }
  const { choices, cue, percussive, arrange, stage } = propose(
    palette,
    picture,
    foreground(palette, r),
    seed,
    reference,
  );
  if (cue !== "direction" && r.on)
    notes.push(
      "The picture suggests " +
        cue +
        ". The material is a guess. Try a note or choose any palette entry.",
    );
  const best = choices[0];
  if (cue !== "direction" && !r.on)
    notes.push(
      `No sound here goes with those words, so ${best.name} is only a guess. ` +
        "raea foley --list WORD finds what there is. Or bring a recording with --library, or make one with raea generate.",
    );
  const named = r.tags?.sound?.toLowerCase().trim() === best.name.toLowerCase();
  const short = named
    ? [best]
    : choices.filter(
        (c, i) =>
          i === 0 ||
          (cue === "direction"
            ? c.matches.length > 0 && c.score >= best.score * 0.65
            : c.action === best.action && !c.opposed.length),
      );
  const plans: Plan[] = [];
  for (let i = 0; plans.length < (r.takes ?? 1); i++) {
    const choice = short[i % short.length];
    // A text-only draft has no observed contact. Leave space for a sweep's
    // lead-in, begin a bed immediately, and keep an authored time exact.
    const at =
      r.at ?? (r.on ? undefined : firstCue(picture.rows.length, choice.action, r, choice.name));
    const base = arrange(palette.materials[choice.index], Math.floor(i / short.length), at);
    const plan = stage(base, r.at !== undefined);
    plans.push(plan);
    // Keep an experimental landmark as a separate performance. It can
    // improve some small reversals and shift a well-placed main hit.
    if (
      !i &&
      compareTiming &&
      detail &&
      r.on &&
      ["hit", "insert", "press", "return", "series", "bounce"].includes(plan.action)
    ) {
      const other = propose(
        palette,
        picture,
        foreground(palette, { ...r, tags: { ...r.tags, timing: "learned" } }),
        seed,
        reference,
      );
      const alt = other.stage(other.arrange(palette.materials[choice.index]));
      if (
        alt.layers.length !== plan.layers.length ||
        alt.layers.some((l, k) => Math.abs(l.at - plan.layers[k].at) >= 480)
      )
        plans.push(alt);
    }
    // Offer both timings for close calls, keeping all other parameters and
    // the exact same source. A chosen time or timing preference wins.
    if (
      !i &&
      !r.tags?.timing &&
      (r.takes ?? 1) > plans.length &&
      plan.layers.some((l) => l.stop !== undefined)
    ) {
      const layers = plan.layers.map((l, k) =>
        l.stop === undefined
          ? l
          : { ...l, proposed: l.at, at: l.stop === l.at ? base.layers[k].at : l.stop },
      );
      plans.push({ ...plan, layers });
    }
  }
  const made: Draft[] = [];
  const scores = plans.map((p, i) =>
    composeScene(palette, picture, r, p, {
      at: r.at,
      textOnly: !r.on,
      seed: seed + i,
      layers: r.layers,
    }),
  );
  const kit = await openPalette(file, scores, palette);
  for (const [i, plan] of scores.entries()) {
    try {
      made.push({
        ...writeTake(dir, "take-" + (seed + i), plan, kit, !!r.stems, notes),
        seed: seed + i,
      });
    } catch (e) {
      notes.push("Take " + (i + 1) + ": " + (e instanceof Error ? e.message : String(e)));
    }
  }
  if (made.length && !made[0].plan.layers.length)
    notes.push("No clear motion in this take. You can place a sound with --at.");
  const suggestion = {
    file: name,
    recordings: made.length ? sources(kit) : undefined,
    cue: r.on || cue === "direction" ? cue : "no picture",
    percussive,
    choices,
    reference: reference
      ? {
          ...reference,
          material: best.name,
          variants: nearest(palette, palette.materials[best.index].cuts, reference)
            .filter((q) => Number.isFinite(q.distance))
            .map((q) => ({ ...q, distance: +q.distance.toFixed(3) })),
        }
      : undefined,
  };
  return { made, suggestion, direction: undefined };
}
