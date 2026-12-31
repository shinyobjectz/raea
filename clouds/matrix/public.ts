// A project's videos by their factors, what was said about them, and where each stands. Everything here is asked by the
// client's own functions, which say who's asking: matrix/index.ts.
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel.js";
import { type MutationCtx, mutation, type QueryCtx, query } from "./_generated/server.js";
import { factors, spot } from "./schema.js";

type Factors = Record<string, string>;
export type Standing = "unmade" | "review" | "changes" | "changing" | "approved";
const standing = v.union(
    v.literal("unmade"),
    v.literal("review"),
    v.literal("changes"),
    v.literal("changing"),
    v.literal("approved"),
  ),
  note = v.object({
    n: v.number(),
    who: v.string(),
    text: v.string(),
    for: factors,
    when: v.number(),
    at: v.optional(v.number()),
    spot,
    answer: v.optional(v.string()),
  });

/** What a video goes by: its factors, in one order whoever wrote them. */
const named = (f: Factors) =>
    JSON.stringify(Object.entries(f).sort(([a], [b]) => (a < b ? -1 : 1))),
  fits = (group: Factors, f: Factors) => Object.entries(group).every(([k, x]) => f[k] === x),
  find = (ctx: QueryCtx, name: string) =>
    ctx.db
      .query("project")
      .withIndex("name", (q) => q.eq("name", name))
      .unique();
async function project(ctx: QueryCtx, name: string) {
  const p = await find(ctx, name);
  if (!p) throw new ConvexError(`there's no project ${name}`);
  return p;
}
const all = async (ctx: QueryCtx, id: Id<"project">) => ({
  videos: await ctx.db
    .query("video")
    .withIndex("key", (q) => q.eq("project", id))
    .collect(),
  log: await ctx.db
    .query("log")
    .withIndex("n", (q) => q.eq("project", id))
    .collect(),
});

/** Where a video stands, as raea works it out: sdk/edit/review.ts. */
function stands(f: Factors, log: Doc<"log">[]) {
  const versions = log.filter((e) => e.op === "made" && named(e.for) === named(f)),
    last = versions.at(-1);
  if (!last) return { versions, last, standing: "unmade" as const };
  const yes = log.findLast((e) => e.op === "approve" && e.on === last.n)?.n,
    about = log.filter((e) => e.op === "note" && e.n > (yes ?? 0) && fits(e.for, f)),
    standing: Standing = about.some((e) => !log.some((a) => a.op === "answer" && a.on === e.n))
      ? "changes"
      : about.some((e) => e.n > last.n)
        ? "changing"
        : yes
          ? "approved"
          : "review";
  return { versions, last, standing };
}

async function add(
  ctx: MutationCtx,
  id: Id<"project">,
  e: Omit<Doc<"log">, "_id" | "_creationTime" | "project" | "n">,
) {
  const n = (await ctx.db.get("project", id))!.head + 1;
  await ctx.db.patch("project", id, { head: n });
  await ctx.db.insert("log", { project: id, n, ...e });
  return n;
}
async function there(ctx: MutationCtx, id: Id<"project">, f: Factors) {
  const key = named(f),
    is = await ctx.db
      .query("video")
      .withIndex("key", (q) => q.eq("project", id).eq("key", key))
      .unique();
  if (!is) await ctx.db.insert("video", { project: id, key, factors: f });
}

export const projects = query({
  args: {},
  returns: v.array(v.object({ name: v.string(), title: v.string() })),
  handler: async (ctx) =>
    (await ctx.db.query("project").collect()).map(({ name, title }) => ({ name, title })),
});

export const matrix = query({
  args: { project: v.string() },
  returns: v.object({
    title: v.string(),
    videos: v.array(
      v.object({
        id: v.string(),
        factors,
        standing,
        versions: v.number(),
        on: v.optional(v.number()),
        file: v.optional(v.string()),
        still: v.optional(v.string()),
      }),
    ),
    notes: v.array(note),
  }),
  handler: async (ctx, args) => {
    const p = await project(ctx, args.project),
      { videos, log } = await all(ctx, p._id);
    return {
      title: p.title,
      videos: videos
        .sort((a, b) => a._creationTime - b._creationTime)
        .map(({ key, factors }) => {
          const { versions, last, standing } = stands(factors, log);
          return {
            ...{ id: key, factors, standing, versions: versions.length },
            ...{ on: last?.n, file: last?.file, still: last?.still },
          };
        }),
      notes: log
        .filter((e) => e.op === "note")
        .map((e) => ({
          ...{ n: e.n, who: e.who, text: e.text!, for: e.for, when: e._creationTime, at: e.at },
          spot: e.spot,
          answer: log.find((a) => a.op === "answer" && a.on === e.n)?.text,
        })),
    };
  },
});

/** The videos a project is to have, before any is made. */
export const plan = mutation({
  args: { project: v.string(), title: v.string(), videos: v.array(factors) },
  returns: v.null(),
  handler: async (ctx, { project: name, title, videos }) => {
    const is = await find(ctx, name),
      id = is?._id ?? (await ctx.db.insert("project", { name, title, head: 0 }));
    if (is && is.title !== title) await ctx.db.patch("project", id, { title });
    for (const f of videos) await there(ctx, id, f);
    return null;
  },
});

/** A video was made, or made again. Sent twice, it's there once. */
export const made = mutation({
  args: {
    ...{ project: v.string(), who: v.string(), for: factors, from: v.string(), file: v.string() },
    still: v.optional(v.string()),
  },
  returns: v.number(),
  handler: async (ctx, { project: name, ...e }) => {
    const { _id: id } = await project(ctx, name),
      had = await ctx.db
        .query("log")
        .withIndex("from", (q) => q.eq("project", id).eq("from", e.from))
        .unique();
    if (had) return had.n;
    await there(ctx, id, e.for);
    return add(ctx, id, { op: "made", ...e });
  },
});

/** Something said about every video with these factors: one square, a whole row, or all of them. */
export const say = mutation({
  args: {
    ...{ project: v.string(), who: v.string(), text: v.string(), for: factors },
    at: v.optional(v.number()),
    spot,
  },
  returns: v.number(),
  handler: async (ctx, { project: name, ...e }) => {
    const { _id: id } = await project(ctx, name);
    if (!e.text.trim()) throw new ConvexError("say something about it");
    if (!(await all(ctx, id)).videos.some((x) => fits(e.for, x.factors)))
      throw new ConvexError("there's no video like that");
    return add(ctx, id, { op: "note", ...e });
  },
});

export const answer = mutation({
  args: { project: v.string(), who: v.string(), on: v.number(), text: v.string() },
  returns: v.number(),
  handler: async (ctx, { project: name, ...e }) => {
    const { _id: id } = await project(ctx, name),
      to = (await all(ctx, id)).log.find((x) => x.n === e.on && x.op === "note");
    if (!to) throw new ConvexError(`there's no note ${e.on}`);
    return add(ctx, id, { op: "answer", for: to.for, ...e });
  },
});

/** A yes to the version somebody watched, and to no newer one. */
export const approve = mutation({
  args: { project: v.string(), who: v.string(), on: v.number() },
  returns: v.number(),
  handler: async (ctx, { project: name, ...e }) => {
    const { _id: id } = await project(ctx, name),
      { log } = await all(ctx, id),
      it = log.find((x) => x.n === e.on && x.op === "made");
    if (!it) throw new ConvexError(`there's no version ${e.on}`);
    if (stands(it.for, log).last!.n !== e.on)
      throw new ConvexError("there's a newer version: watch that one first");
    return add(ctx, id, { op: "approve", for: it.for, ...e });
  },
});

/** What happened after `n`, for raea to act on. */
export const since = query({
  args: { project: v.string(), n: v.number() },
  returns: v.array(
    v.object({
      ...{ n: v.number(), op: v.string(), who: v.string(), for: factors },
      ...{ text: v.optional(v.string()), on: v.optional(v.number()), at: v.optional(v.number()) },
    }),
  ),
  handler: async (ctx, args) => {
    const { _id: id } = await project(ctx, args.project);
    return (
      await ctx.db
        .query("log")
        .withIndex("n", (q) => q.eq("project", id).gt("n", args.n))
        .take(200)
    ).map(({ n, op, who, for: f, text, on, at }) => ({ n, op, who, for: f, text, on, at }));
  },
});
