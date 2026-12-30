// The way in to a client's part, for the raea server that workspace is on. Its key only opens that workspace's: it's made from
// ours and the workspace's name (sdk/own.ts makes the same).
import { ConvexError, v } from "convex/values";
import { components } from "./_generated/api.js";
import { env, mutation, query } from "./_generated/server.js";
import { PARTS } from "./parts.js";

const bytes = (t: string) => new TextEncoder().encode(t);
async function its({ of, key }: { of: string; key: string }) {
  const by = await crypto.subtle.importKey(
      "raw",
      bytes(env.RAEA_KEY),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    ),
    is = Uint8Array.from(key.match(/[0-9a-f]{2}/g) ?? [], (x) => Number.parseInt(x, 16));
  if (!(await crypto.subtle.verify("HMAC", by, is, bytes(of)))) throw new ConvexError("no");
  return PARTS.includes(of) ? (components as Record<string, any>)[of] : undefined;
}
const door = { of: v.string(), key: v.string() };

/** What a workspace's part adds to the app, as it is now. */
export const read = query({
  args: door,
  handler: async (ctx, who) => {
    const part = await its(who);
    if (!part) return { settings: [], tools: [] };
    return {
      settings: await ctx.runQuery(part.settings.read, {}),
      tools: await ctx.runQuery(part.tools.list, {}),
    };
  },
});
/** Why something can't go out yet, if it can't. */
export const before = query({
  args: { ...door, going: v.string() },
  handler: async (ctx, { of, key, going }): Promise<string | null> => {
    const part = await its({ of, key });
    return part ? ctx.runQuery(part.rules.before, { going }) : null;
  },
});
export const set = mutation({
  args: {
    ...door,
    ...{ at: v.string(), name: v.string(), who: v.string() },
    value: v.union(v.string(), v.boolean()),
  },
  handler: async (ctx, { of, key, ...args }) => {
    const part = await its({ of, key });
    if (!part) throw new ConvexError("there's nothing here of its own");
    await ctx.runMutation(part.settings.set, args);
  },
});
const used = {
  ...door,
  ...{ name: v.string(), by: v.string(), had: v.string() },
  given: v.record(v.string(), v.string()),
};
/** What raea is to ask elsewhere before a tool can do its work. */
export const asks = query({
  args: used,
  handler: async (ctx, { of, key, ...args }): Promise<string> => {
    const part = await its({ of, key });
    if (!part) throw new ConvexError("there's nothing here of its own");
    return ctx.runQuery(part.tools.asks, args);
  },
});
export const use = mutation({
  args: used,
  handler: async (ctx, { of, key, ...args }) => {
    const part = await its({ of, key });
    if (!part) throw new ConvexError("there's nothing here of its own");
    return ctx.runMutation(part.tools.use, args);
  },
});
