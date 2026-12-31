import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  chosen: defineTable({ name: v.string(), is: v.union(v.string(), v.boolean()) }).index("name", [
    "name",
  ]),
  /** an app somebody wants filmed, until it is */
  filming: defineTable({ app: v.string(), who: v.string(), done: v.boolean() }).index("done", [
    "done",
  ]),
});
