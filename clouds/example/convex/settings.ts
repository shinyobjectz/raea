// The Android phone apps are filmed on: how it's to be, and what's waiting for it.
import { settings } from "@raea/clouds/part";
import type { DataModel } from "./_generated/dataModel.js";
import type { QueryCtx } from "./_generated/server.js";

const USUAL = {
  "Agents may use it": true,
  "Film first": false,
  "Turn off after": "15 minutes",
  "Android version": "16",
};
type Name = keyof typeof USUAL;
export async function chosen<K extends Name>(ctx: Pick<QueryCtx, "db">, name: K) {
  const is = await ctx.db
    .query("chosen")
    .withIndex("name", (q) => q.eq("name", name))
    .unique();
  return (is?.is ?? USUAL[name]) as (typeof USUAL)[K];
}
export const waiting = (ctx: Pick<QueryCtx, "db">) =>
  ctx.db
    .query("filming")
    .withIndex("done", (q) => q.eq("done", false))
    .take(100);

export const { read, set } = settings<DataModel>({
  emulator: {
    title: "Android",
    says: "The phone apps are filmed on",
    icon: "phone",
    rows: async (ctx) => {
      const n = (await waiting(ctx)).length;
      return [
        {
          name: "Waiting to be filmed",
          kind: "state",
          is: n ? `${n} ${n === 1 ? "app" : "apps"}` : "Nothing",
          tone: n ? "soon" : "good",
        },
        {
          name: "Agents may use it",
          says: "Off keeps it for people",
          kind: "switch",
          is: await chosen(ctx, "Agents may use it"),
        },
        {
          name: "Film first",
          says: "Nothing goes out while an app is waiting",
          kind: "switch",
          is: await chosen(ctx, "Film first"),
        },
        {
          name: "Turn off after",
          says: "With nobody using it",
          kind: "one",
          of: ["5 minutes", "15 minutes", "1 hour"],
          is: await chosen(ctx, "Turn off after"),
        },
        {
          name: "Android version",
          kind: "one",
          of: ["14", "15", "16"],
          is: await chosen(ctx, "Android version"),
        },
        { name: "Forget what's waiting", kind: "do" },
      ];
    },
    set: async (ctx, name, value) => {
      if (name === "Forget what's waiting") {
        for (const x of await waiting(ctx)) await ctx.db.delete("filming", x._id);
        return;
      }
      const is = await ctx.db
        .query("chosen")
        .withIndex("name", (q) => q.eq("name", name))
        .unique();
      if (is) await ctx.db.patch("chosen", is._id, { is: value });
      else await ctx.db.insert("chosen", { name, is: value });
    },
  },
});
