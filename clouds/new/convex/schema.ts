// Tables of your own. Projects, videos, comments and approvals aren't here: raea has those.
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  /** what's been chosen in Settings, by its name */
  chosen: defineTable({ name: v.string(), is: v.union(v.string(), v.boolean()) }).index("name", [
    "name",
  ]),
});
