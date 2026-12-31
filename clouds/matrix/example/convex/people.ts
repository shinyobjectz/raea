import { v } from "convex/values";
import { internalMutation } from "./_generated/server.js";
import { query } from "./who.js";

export const me = query({
  args: {},
  handler: async (ctx) => ({ name: ctx.who.name, approves: ctx.who.approves }),
});

/** Lets somebody in, or changes what they may do: npx convex run people:add '{"email":"…","name":"…","approves":false}' */
export const add = internalMutation({
  args: { email: v.string(), name: v.string(), approves: v.boolean() },
  handler: async (ctx, args) => {
    const is = await ctx.db
      .query("people")
      .withIndex("email", (q) => q.eq("email", args.email))
      .unique();
    if (is) await ctx.db.patch("people", is._id, args);
    else await ctx.db.insert("people", args);
  },
});
