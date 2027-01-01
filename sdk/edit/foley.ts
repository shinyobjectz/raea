// Independent observations about sound effects. A scene can use any file and any timing
// without consulting this code, or running a model at playback or render time.
import { randomInt } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "../path.ts";
import { cached, session } from "../../zoo/models.ts";
import { ffmpeg, samples } from "../ffmpeg.ts";
import { type Cue, cuesOf } from "./cues.ts";
import { RATE } from "./cut.ts";
import { kinds, soundNames } from "./listen.ts";
import { fitTexture, type Texture } from "../texture";
import { excite, type Material } from "../foley";
import { fitMaterial } from "./material";
import { fitFragments } from "./fragments";
import { storyAt } from "./story.ts";
import { describe, measure, stereo } from "./foley/report.ts";
export { describe, measure };
import type { LayerNote } from "./foley/scene.ts";
import { draft, type StemFile } from "./foley/draft.ts";
import { fps as motionFps } from "./foley/motion.ts";
import type { Plan } from "./foley/plan.ts";

export type Direction = { note?: string; tags?: Record<string, string> };
type Request = Direction & {
  files: string[];
  stems?: boolean;
  layers?: LayerNote[];
  palette?: string;
  library?: string[];
  on?: string;
  at?: number;
  with?: string;
  out?: string;
  takes?: number;
  replay?: string;
  take?: number;
  seconds?: number;
  seed?: number;
  noise?: number;
  seen?: boolean;
  texture?: boolean;
  material?: boolean;
  fragments?: boolean;
  contacts?: boolean;
  story?: string[];
  work?: string;
};

type Label = { name: string; score: number };
type Take = ReturnType<typeof measure> & {
  src: string;
  stems?: StemFile[];
  plan?: Plan;
  texture?: Texture;
  material?: Material;
  seed?: number;
  labels?: Label[];
  mentioned?: Label[];
  similarity?: number;
};
type Source = {
  stems?: StemFile[];
  stemAudio?: string[];
  file: string;
  seed?: number;
  plan?: Plan;
  samples?: Buffer;
};

// Give a fitted material a new gesture on the listening page. Only the page
// keeps this demonstration. The exported recipe accepts any other motion.
function audition(material: Material) {
  const count = material.fragments?.contact ? material.fragments.pieces.length : 0;
  const pcm = new Int16Array(count ? (count * RATE) / 2 : RATE * 3);
  let voice = excite(material);
  for (let frame = 0; frame < pcm.length / 960; frame++) {
    if (count && frame % 25 === 0) voice = excite({ ...material, seed: 1 + frame / 25 });
    const t = frame / 50;
    const motion = count
      ? 1
      : t < 1.5
        ? 0.6 * Math.sin((t * Math.PI) / 1.5)
        : t < 1.9
          ? 0
          : Math.sin((Math.PI * (t - 1.9)) / 1.1) ** 2;
    const emit = voice({ motion }, 960);
    for (let i = 0; i < 960; i++)
      pcm[frame * 960 + i] = Math.round(32767 * Math.max(-1, Math.min(1, emit())));
  }
  return Buffer.from(pcm.buffer).toString("base64");
}

/** Describe what YAMNet heard, including low scores for names in the direction.
 *  For reference comparisons average the embeddings with more weight on audible windows. */
async function listener(prompt: string) {
  const engine = await session("yamnet.onnx"),
    names = await soundNames(),
    words = new Set(prompt.toLowerCase().match(/[a-z]+/g));
  return async (file: string) => {
    let x = await samples(file, { rate: 16000 });
    if (x.length < 15360) {
      const padded = new Float32Array(15360);
      padded.set(x);
      x = padded;
    }
    const scores = new Float32Array(names.length),
      vector = new Float64Array(1024);
    for await (const [from, sure, embedding] of kinds(x, engine)) {
      const start = Math.round(from * 16000);
      let power = 0;
      for (let j = start; j < Math.min(x.length, start + 15360); j++) power += x[j] * x[j];
      if (!power) continue;
      for (let j = 0; j < scores.length; j++) scores[j] = Math.max(scores[j], sure[j]);
      const weight = Math.sqrt(power);
      for (let j = 0; j < embedding.length; j++) vector[j] += weight * embedding[j];
    }
    const norm = Math.hypot(...vector);
    if (!norm) return;
    const sorted = names
      .map((name, i) => ({ name, score: +scores[i].toFixed(4) }))
      .sort((a, b) => b.score - a.score);
    return {
      vector: vector.map((v) => v / norm),
      labels: sorted.filter((l) => l.name !== "Silence").slice(0, 4),
      mentioned: sorted
        .filter(({ name }) =>
          name
            .toLowerCase()
            .split(",")
            .some((part) => {
              const terms = part.match(/[a-z]+/g);
              return terms?.length && terms.every((word) => words.has(word));
            }),
        )
        .slice(0, 4),
    };
  };
}

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The optional local renderer accepts the upstream MLX CLI arguments. Only generation
 *  enters here. A failed seed leaves every other take available. */
async function generate(r: Request, prompt: string, dir: string, notes: string[]) {
  const made: Source[] = [],
    runner = process.env.RAEA_SA3;
  if (!runner) {
    notes.push("No sound generator found. Set RAEA_SA3 to the sa3 executable to make new takes.");
    return made;
  }
  const first = r.seed ?? randomInt(0, 2 ** 31),
    temp = mkdtempSync(join(tmpdir(), "raea-foley-")),
    reference = join(temp, "reference.wav");
  try {
    const extra: string[] = [];
    if (r.with) {
      try {
        await ffmpeg([
          "-i",
          resolve(r.with),
          "-vn",
          "-ac",
          "2",
          "-ar",
          "44100",
          "-c:a",
          "pcm_s16le",
          reference,
        ]);
        extra.push("--init-audio", reference, "--init-noise-level", String(r.noise ?? 0.5));
      } catch {
        notes.push("Could not read the reference for generation. Using text alone.");
      }
    }
    for (let i = 0; i < (r.takes ?? 0); i++) {
      const seed = first + i,
        file = join(dir, `take-${seed}.wav`);
      try {
        await promisify(execFile)(runner, [
          "--dit",
          "sm-sfx",
          "--decoder",
          "same-s",
          "--prompt",
          prompt,
          "--seconds",
          String(r.seconds ?? 2),
          "--seed",
          String(seed),
          ...extra,
          "--out",
          file,
        ]);
        if (!existsSync(file)) throw new Error("no WAV was returned");
        made.push({ file, seed });
      } catch (e) {
        notes.push(`Sound generator, seed ${seed}: ${why(e).trim().split("\n").at(-1)}`);
        if ((e as NodeJS.ErrnoException).code === "ENOENT") break;
      }
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  return made;
}

export async function foley(r: Request) {
  if (!r.palette && (r.library?.length || r.replay || (r.takes && !process.env.RAEA_SA3)))
    r = { ...r, palette: "builtin" };
  let direction: Direction = { note: r.note, tags: r.tags };
  const notes: string[] = [],
    prompt = describe(r),
    takes: Take[] = [];
  // A new run cannot replace an earlier mix decision or an imported asset.
  let folder: string | undefined;
  if (r.out) {
    folder = resolve(r.out);
    mkdirSync(folder, { recursive: true });
    if (
      existsSync(join(folder, "foley.json")) ||
      existsSync(join(folder, "listen.html")) ||
      (r.palette && existsSync(join(folder, "CREDITS.txt"))) ||
      ((r.takes || r.palette) &&
        readdirSync(folder).some((f) => /^(?:take-.*|edited(?:-.*)?)\.wav$/i.test(f)))
    )
      folder = mkdtempSync(join(folder, "run-"));
  } else if (r.takes || r.palette) folder = mkdtempSync(resolve("foley-"));
  const path = (file: string) => relative(folder ?? process.cwd(), resolve(file));
  const events: (Cue | { kind: "mark"; at: number })[] = [];
  if (r.at !== undefined) events.push({ kind: "mark", at: r.at });
  const inputs: Source[] = r.files.map((file) => ({ file }));
  let palette: Awaited<ReturnType<typeof draft>>["suggestion"] | undefined;
  if (r.palette && folder) {
    try {
      const { made, suggestion, direction: original } = await draft(r.palette, r, folder, notes);
      if (original) direction = original;
      palette = suggestion;
      inputs.push(...made);
      if (r.at === undefined) {
        const first = made[0]?.plan;
        const marks = new Set(
          first?.layers
            .map((l) => l.at + (first.offset ?? 0))
            .filter((at) => at >= 0 && at < first.frames * (RATE / motionFps)),
        );
        for (const at of [...marks].sort((a, b) => a - b)) events.push({ kind: "mark", at });
      }
    } catch (e) {
      notes.push(`Palette: ${why(e)}`);
    }
  } else if (r.on && r.at === undefined) {
    try {
      for (const event of await cuesOf(resolve(r.on))) events.push(event);
    } catch (e) {
      notes.push(`Picture: ${why(e)}`);
    }
  }

  const story = r.story?.flatMap((file) => {
    try {
      return storyAt(resolve(file), r.work, events);
    } catch (e) {
      notes.push(`Story ${file}: ${why(e)}`);
      return [];
    }
  });
  if (!r.palette && r.takes && folder) inputs.push(...(await generate(r, prompt, folder, notes)));
  let hear: Awaited<ReturnType<typeof listener>> | undefined;
  if ((!r.palette && inputs.length) || r.with || (r.seen && inputs.length)) {
    if (r.seen || (cached("yamnet.onnx") && cached("yamnet-names.csv"))) {
      try {
        hear = await listener(prompt);
      } catch (e) {
        notes.push(`Labels unavailable: ${why(e)}`);
      }
    } else notes.push("YAMNet isn't cached. --seen fetches it for sound labels.");
  }

  let referenceVector: Float64Array | undefined;
  // Keep short previews in the local listening page. Scheduling a decoded buffer
  // avoids the variable startup delay of a separate media player per take.
  const pcm: string[] = [],
    stemPcm: Record<number, string[]> = {},
    auditions: Record<number, string> = {};
  async function inspect(
    { file, seed, plan, stems, stemAudio, samples: raw }: Source,
    reference = false,
  ) {
    const src = path(file);
    try {
      // Generated sound is already in memory, quantized exactly as in the WAV.
      const sound = raw ? stereo(raw, plan) : await samples(resolve(file), { channels: 2 });
      if (!sound.length) throw new Error("no sound to measure");
      const take: Take = { src, seed, plan, ...(stems ? { stems } : {}), ...measure(sound) };
      if (r.texture) {
        take.texture = fitTexture(sound);
      }
      if (r.material || r.fragments || r.contacts) {
        take.material = fitMaterial(sound);
        if ((r.fragments || r.contacts) && take.material) {
          const fragments = fitFragments(sound, r.contacts, take.attacks);
          if (fragments) {
            if (fragments.contact)
              take.material = {
                grainTexture: take.material.grainTexture ?? take.material.texture,
                impact: 0.15,
                decay: 0.04,
              };
            take.material.fragments = fragments;
          } else
            notes.push(
              "Kept the procedural material for " +
                src +
                " because no usable fragments were found.",
            );
        }
      }
      if ((r.texture || r.material || r.contacts || r.fragments) && !take.texture && !take.material)
        notes.push("No audible texture in " + src);
      if (folder) {
        if (stemAudio) stemPcm[pcm.length] = stemAudio;
        if (take.material?.fragments) auditions[pcm.length] = audition(take.material);
        if (raw) pcm.push(raw.toString("base64"));
        else {
          const frames = Int16Array.from(sound, (v) =>
            Math.round(Math.max(-1, Math.min(1, v)) * 32767),
          );
          pcm.push(Buffer.from(frames.buffer).toString("base64"));
        }
      }
      if (hear)
        try {
          const result = await hear(resolve(file));
          if (result) {
            const { vector, labels, mentioned } = result;
            if (reference) referenceVector = vector;
            else if (referenceVector)
              take.similarity = +referenceVector
                .reduce((s, v, i) => s + vector[i] * v, 0)
                .toFixed(4);
            Object.assign(take, { labels, mentioned });
          }
        } catch (e) {
          notes.push(`Labels for ${src}: ${why(e)}`);
        }
      return take;
    } catch (e) {
      notes.push(`${src}: ${why(e)}`);
    }
  }
  const reference = r.with ? await inspect({ file: r.with }, true) : undefined;
  for (const source of inputs) {
    const take = await inspect(source);
    if (take) takes.push(take);
  }
  const data = {
    rate: RATE,
    direction,
    prompt: describe(direction),
    video: r.on && path(r.on),
    events,
    story,
    reference,
    palette,
    generation:
      !r.palette && r.takes
        ? { seconds: r.seconds ?? 2, noise: r.with ? (r.noise ?? 0.5) : undefined }
        : undefined,
    takes,
    notes,
  };
  if (folder) {
    writeFileSync(join(folder, "foley.json"), JSON.stringify(data, null, 2) + "\n");
    const template = readFileSync(new URL("./foley.html", import.meta.url), "utf8");
    writeFileSync(
      join(folder, "listen.html"),
      template.replace("/*REPORT*/", () =>
        JSON.stringify({ ...data, pcm, auditions, stemPcm }).replaceAll("<", "\\u003c"),
      ),
    );
  }
  return { folder, ...data };
}
