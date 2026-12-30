// Your own tables. Projects, videos, comments and approvals aren't here: raea's matrix keeps those (convex/ads.ts).
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  people: defineTable({ email: v.string(), name: v.string(), approves: v.boolean() }).index(
    "email",
    ["email"],
  ),
  slots: defineTable({
    cafe: v.string(),
    day: v.string(),
    project: v.string(),
    video: v.string(),
  }).index("day", ["day", "cafe"]),
});
