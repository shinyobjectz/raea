import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const factors = v.record(v.string(), v.string());
/** where in the picture, across and down, from 0 to 1 */
export const spot = v.optional(v.array(v.number()));
/** What was made, said, answered and approved. It's only added to, and where a video stands follows from it. */
export const op = v.union(
  v.literal("made"),
  v.literal("note"),
  v.literal("answer"),
  v.literal("approve"),
);

export default defineSchema({
  project: defineTable({ name: v.string(), title: v.string(), head: v.number() }).index("name", [
    "name",
  ]),
  video: defineTable({ project: v.id("project"), key: v.string(), factors }).index("key", [
    "project",
    "key",
  ]),
  log: defineTable({
    project: v.id("project"),
    /** its place in the project, from 1 */
    n: v.number(),
    op,
    who: v.string(),
    /** the videos it's for: the ones with all of these */
    for: factors,
    /** the version that was watched, or the note that's answered */
    on: v.optional(v.number()),
    text: v.optional(v.string()),
    /** a moment, in seconds */
    at: v.optional(v.number()),
    spot,
    file: v.optional(v.string()),
    still: v.optional(v.string()),
    /** what raea calls it, so that it's sent twice and there once */
    from: v.optional(v.string()),
  })
    .index("n", ["project", "n"])
    .index("from", ["project", "from"]),
});
