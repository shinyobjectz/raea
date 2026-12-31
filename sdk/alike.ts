// What posts look like and what's said in them, as numbers: near for two that are alike, and for words that say what's in
// them. It finds the copies of an ad, more like a post, and posts by what's meant. Each folder of posts has its own in alike.csv, so no post is
// paid for twice, and the workspace's index has them all to search. With no index here, they're all compared each time.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "./path.ts";
import { json } from "./edit/project.ts";
import { has, outside } from "./outside.ts";
import { ffmpeg, probe } from "./ffmpeg.ts";

const MODEL = "google/gemini-embedding-2",
  FILE = "alike.csv",
  /** Of 295 real posts, every pair this near was one ad: another size, language or cut of it. */
  COPY = 0.96;
type Shown = { id: string; on: string; files?: string[]; picture?: string; said?: string };
/** A post has one of these for how it looks and another for what's said in it. They're ranked apart, since words are
 *  always nearer to words than to a picture. */
const SAID = "+said",
  /** how far down each is looked, however few are wanted, so the same post is as high */
  DEEP = 60;
type Pay = { check: () => void; pay: (what: string, usd: number) => void };

const unit = (v: number[]) => {
  const long = Math.hypot(...v) || 1;
  return v.map((x) => x / long);
};
/** What a service that isn't raea's answers: to something it's sent, or only asked. */
export async function answer(path: string, body?: object, wait = 60e3): Promise<any> {
  const r = await outside(path, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(wait),
    }),
    is: any = await r.json();
  if (!r.ok) throw new Error(is.error?.message ?? is.error ?? r.status);
  return is;
}
/** Does something with each of these, only so many at once. */
export async function each<T>(all: T[], many: number, does: (x: T) => Promise<unknown>) {
  const left = all.values();
  await Promise.all(
    Array.from({ length: many }, async () => {
      for (const x of left) await does(x);
    }),
  );
}
async function ask(parts: object[], pay: Pay): Promise<number[][]> {
  pay.check();
  const input = parts.map((x) => ({ content: [x] })),
    is = await answer("seen/embeddings", { model: MODEL, dimensions: 768, input });
  if (is.data?.length !== parts.length)
    throw new Error(is.error?.message ?? is.error ?? "it left some out");
  pay.pay("alike", is.usage?.cost ?? 0);
  return is.data.map((x: any) => unit(x.embedding));
}
export const snap = (file: string, at = 0) =>
  ffmpeg([
    ...(at ? ["-ss", `${at}`] : []),
    ...["-i", file, "-frames:v", "1", "-vf", "scale=384:384:force_original_aspect_ratio=decrease"],
    ..."-f image2pipe -c:v mjpeg -".split(" "),
  ]);
/** Three moments of a video, or as many of its pictures. */
async function moments(dir: string, p: Shown): Promise<Buffer[]> {
  const film = p.files?.find((f) => f.endsWith(".mp4")),
    at = (f?: string) => (f && existsSync(join(dir, f)) ? [join(dir, f)] : []);
  if (film && at(film).length) {
    const [file] = at(film),
      { seconds } = await probe(file);
    return Promise.all([0.3, seconds / 3, (seconds * 2) / 3].map((t) => snap(file, t)));
  }
  const pictures = (p.files ?? []).flatMap(at).slice(0, 3);
  return Promise.all((pictures.length ? pictures : at(p.picture)).map((f) => snap(f)));
}
/** What a folder is called in the index: the end of where it is, which is the same wherever the workspaces are kept. */
const called = (dir: string) => dir.split("/").slice(-3).join("/");
const index = (what: "write" | "query", body: object) => answer(`index/${what}`, body, 30e3);
/** Puts all that's known of a folder in the index. What's there already is written over with the same. */
export async function keep(dir: string) {
  const all = [...vectors(dir)],
    folder = called(dir);
  for (let i = 0; i < all.length; i += 500)
    await index("write", {
      distance_metric: "cosine_distance",
      upsert_rows: all.slice(i, i + 500).map(([post, v]) => ({
        id: createHash("sha1").update(`${folder}/${post}`).digest("hex"),
        vector: unit([...v]),
        folder,
        post: post.replace(SAID, ""),
        kind: post.endsWith(SAID) ? "said" : "seen",
      })),
    });
}
/** What's known of a folder's posts already. */
export function vectors(dir: string): Map<string, Float32Array> {
  const file = join(dir, FILE);
  return new Map(
    (existsSync(file) ? readFileSync(file, "utf8").split("\n") : []).flatMap((l) => {
      const [id, is] = l.split(",");
      return is ? [[id, Float32Array.from(new Int8Array(Buffer.from(is, "base64")))]] : [];
    }),
  );
}
const shown = (b: Buffer) => ({
  type: "image_url",
  image_url: { url: `data:image/jpeg;base64,${b.toString("base64")}` },
});
/** Looks at the posts nobody has looked at yet, and at what's said in them. One that can't be seen is like no other. */
export const see = (dir: string, posts: Shown[], pay: Pay, tell: (what: string) => void) =>
  learn(
    dir,
    posts.map((p) => ({ id: p.id, look: () => moments(dir, p), said: p.said })),
    pay,
    tell,
  );
/** The same for anything: pictures of it, and what's said in it. */
export async function learn(
  dir: string,
  all: { id: string; look?: () => Promise<Buffer[]>; said?: string }[],
  pay: Pay,
  tell: (what: string) => void = () => {},
  /** how many at once */
  many = 8,
) {
  if (!has("seen")) return;
  const had = vectors(dir),
    left = all.flatMap(({ id, look, said }) => [
      ...(look && !had.has(id) ? [[id, async () => (await look()).map(shown)] as const] : []),
      ...(said && !had.has(id + SAID)
        ? [[id + SAID, async () => [{ type: "text", text: said.slice(0, 4000) }]] as const]
        : []),
    ]);
  if (!left.length) return;
  let not = "";
  await each(left, many, async ([id, parts]) => {
    try {
      const all = await parts();
      if (!all.length) return;
      const got = await ask(all, pay),
        sum = unit(got[0].map((_, i) => got.reduce((a, v) => a + v[i], 0))),
        most = Math.max(...sum.map(Math.abs)),
        small = Int8Array.from(sum, (x) => Math.round((x / most) * 127));
      appendFileSync(join(dir, FILE), `${id},${Buffer.from(small.buffer).toString("base64")}\n`);
    } catch (e: any) {
      not = e.message;
    }
  });
  if (has("index")) await keep(dir).catch((e: Error) => (not ||= e.message));
  if (not) tell(`Some posts couldn't be compared with the others (${not})`);
}
export function near(a: ArrayLike<number>, b: ArrayLike<number>) {
  let ab = 0,
    aa = 0,
    bb = 0;
  for (let i = 0; i < a.length; i++) {
    ab += a[i] * b[i];
    aa += a[i] ** 2;
    bb += b[i] ** 2;
  }
  return ab / Math.sqrt(aa * bb);
}
/** Which posts are another copy of one that comes before them, by their ids. Only what's paid for is run in copies:
 *  something posted twice was seen twice, and each did as it did. */
export function copies(posts: Pick<Shown, "id" | "on">[], seen: Map<string, Float32Array>) {
  const same = new Map<string, string>(),
    firsts: Pick<Shown, "id" | "on">[] = [];
  for (const p of posts) {
    if (p.on !== "ads" && p.on !== "youtube") continue;
    const v = seen.get(p.id),
      of = v && firsts.find((f) => f.on === p.on && near(seen.get(f.id)!, v) >= COPY);
    if (of) same.set(p.id, of.id);
    else if (v) firsts.push(p);
  }
  return same;
}
/** The posts that say these very words, two of them or more, however they're written. */
function verbatim(what: string, dirs: string[]): string[] {
  const bare = (t = "") =>
      ` ${t
        .toLowerCase()
        .replace(/['’]/g, "")
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim()} `,
    want = bare(what);
  if (want.trim().split(" ").length < 2) return [];
  return dirs
    .flatMap((d) => json<{ posts: Shown[] }>(join(d, "found.json"))?.posts ?? [])
    .filter((p) => bare(p.said).includes(want))
    .map((p) => p.id);
}
/** The posts most like one of them, or like what's said, the nearest first: those that say just that, then by how they look
 *  and by what's said in them, whichever puts them higher. */
export async function like(what: string, dirs: string[], pay: Pay, most = 24): Promise<string[]> {
  const all = new Map(dirs.flatMap((d) => [...vectors(d)])),
    asked = all.has(what)
      ? undefined
      : has("seen") && (await ask([{ type: "text", text: what }], pay))[0],
    ranked = await Promise.all(
      ["", SAID].map(async (kind) => {
        const to = all.get(what + kind) ?? asked;
        if (!to) return [];
        if (has("index"))
          return (
            await index("query", {
              rank_by: ["vector", "ANN", unit([...to])],
              filters: [
                "And",
                [
                  ["folder", "In", dirs.map(called)],
                  ["kind", "Eq", kind ? "said" : "seen"],
                ],
              ],
              limit: DEEP,
              include_attributes: ["post"],
            })
          ).rows.map((r: any) => r.post as string);
        return [...all]
          .filter(([id]) => id.endsWith(SAID) === !!kind)
          .map(([id, v]) => [id.replace(SAID, ""), near(to, v)] as const)
          .sort((a, b) => b[1] - a[1])
          .slice(0, DEEP)
          .map(([id]) => id);
      }),
    ),
    // a place in either list counts for more the higher it is, and one that's in both is likelier
    score = new Map<string, number>();
  for (const l of ranked)
    for (const [i, id] of l.filter((id: string) => id !== what).entries())
      score.set(id, (score.get(id) ?? 0) + 1 / (i + 10));
  const like = [...score].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  return [...new Set([...verbatim(what, dirs), ...like])].slice(0, most);
}
