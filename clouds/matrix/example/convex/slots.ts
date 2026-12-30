// A made-up client's own part: the days its cafés post, and only what's approved.
import { ConvexError, v } from "convex/values";
import { components } from "./_generated/api.js";
import { mutation, query } from "./who.js";

export const book = mutation({
  args: { cafe: v.string(), day: v.string(), project: v.string(), video: v.string() },
  handler: async (ctx, args) => {
    const { videos } = await ctx.runQuery(components.matrix.public.matrix, {
      project: args.project,
    });
    if (videos.find((x) => x.id === args.video)?.standing !== "approved")
      throw new ConvexError("nobody approved that one yet");
    await ctx.db.insert("slots", args);
  },
});

/** The days that are booked, with where each video stands now. */
export const calendar = query({
  args: { project: v.string() },
  handler: async (ctx, args) => {
    const { videos } = await ctx.runQuery(components.matrix.public.matrix, args);
    return (await ctx.db.query("slots").withIndex("day").take(100)).map(({ cafe, day, video }) => ({
      ...{ cafe, day },
      standing: videos.find((x) => x.id === video)?.standing,
    }));
  },
});
