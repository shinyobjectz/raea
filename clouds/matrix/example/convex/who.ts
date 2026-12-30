// Who's asking. Make every function with `query` and `mutation` from here: `ctx.who` is the person, and somebody who isn't
// in `people` is refused before the function runs.
import { customCtx, customMutation, customQuery } from "convex-helpers/server/customFunctions";
import { ConvexError } from "convex/values";
import type { QueryCtx } from "./_generated/server.js";
import { mutation as anyMutation, query as anyQuery } from "./_generated/server.js";

export async function person(ctx: Pick<QueryCtx, "db" | "auth">) {
  const email = (await ctx.auth.getUserIdentity())?.email,
    is =
      email &&
      (await ctx.db
        .query("people")
        .withIndex("email", (q) => q.eq("email", email))
        .unique());
  if (!is) throw new ConvexError("sign in first");
  return is;
}
const known = customCtx(async (ctx: QueryCtx) => ({ who: await person(ctx) }));
export const query = customQuery(anyQuery, known);
export const mutation = customMutation(anyMutation, known);
